package com.evote.backend.blockchain.remote;

import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.mapper.ElectionMapper;
import com.evote.backend.election.repository.ElectionRepository;
import com.evote.backend.candidate.repository.CandidateRepository;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.client.RestClientResponseException;
import lombok.RequiredArgsConstructor;
import tools.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.util.List;
import java.util.UUID;

@Service @RequiredArgsConstructor
public class TransactionCoordinator {
    private final ChainOperationRepository operations;
    private final TxServiceClient client;
    private final ElectionRepository elections;
    private final CandidateRepository candidates;
    private final ObjectMapper json;

    // Persist the command before crossing the HTTP boundary. Replays use the same UUID.
    public synchronized OperationStatus submit(UUID id, String kind, UUID resourceId, String path, Object payload, Object context) {
        String body = json.writeValueAsString(payload);
        String contextJson = json.writeValueAsString(context);
        var existing = operations.findById(id);
        ChainOperation op;
        if (existing.isPresent()) {
            op = existing.get();
            if (!body.equals(op.getPayload()) || !contextJson.equals(op.getContextJson()) || !path.equals(op.getPath()))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Idempotency key already used with a different request");
        } else {
            op = new ChainOperation(); op.setId(id); op.setKind(kind); op.setPath(path);
            op.setResourceId(resourceId); op.setPayload(body); op.setContextJson(contextJson);
            operations.saveAndFlush(op);
        }
        reconcile(op);
        return OperationStatus.of(operations.findById(id).orElseThrow());
    }
    public synchronized OperationStatus status(UUID id) {
        var op = operations.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        reconcile(op); return OperationStatus.of(operations.findById(id).orElseThrow());
    }
    @Scheduled(fixedDelayString = "${tx-service.poll-ms:2000}")
    public synchronized void reconcilePending() {
        for (var op : operations.findTop50ByStateNotInOrderByCreatedAtAsc(List.of("confirmed", "failed"))) {
            try { reconcile(op); }
            catch (RuntimeException ignored) { /* A later pass resumes the durable operation. */ }
        }
    }
    private void reconcile(ChainOperation op) {
        if (List.of("confirmed", "failed").contains(op.getState())) return;
        TxOperation remote;
        try {
            remote = op.getRemoteId() == null ? client.submit(op.getPath(), op.getId().toString(), op.getPayload()) : client.get(op.getRemoteId());
        } catch (RestClientResponseException e) {
            // These responses are definitive rejections before acceptance. Unknown outcomes remain pending.
            if (List.of(400,409,413,415,422).contains(e.getStatusCode().value())) {
                op.setState("failed"); op.setErrorCode("TX_REQUEST_REJECTED");
                op.setErrorMessage("Transaction service rejected the request"); operations.saveAndFlush(op);
            }
            return;
        } catch (org.springframework.web.client.ResourceAccessException e) { return; }
        if (remote == null) return;
        op.setRemoteId(remote.operationId()); op.setTransactionHash(remote.txHash()); op.setBlockNumber(remote.blockNumber());
        if ("confirmed".equals(remote.state())) applyConfirmed(op, remote);
        op.setState(remote.state());
        if (remote.error() != null) { op.setErrorCode(remote.error().get("code")); op.setErrorMessage(remote.error().get("message")); }
        operations.saveAndFlush(op);
    }
    private void applyConfirmed(ChainOperation op, TxOperation remote) {
        if ("create".equals(op.getKind()) && !elections.existsById(op.getResourceId())) {
            var request = json.readValue(op.getContextJson(), ElectionCreateRequest.class);
            var result = remote.result();
            var entity = ElectionMapper.toElectionEntity(request, Long.valueOf(result.get("semaphoreGroupId")),
                    result.get("electionAddress"), new BigInteger(result.get("electionId")));
            entity.setId(op.getResourceId());
            elections.saveAndFlush(entity);
            // A retry repairs candidate links if the process stopped after saving the election.
        }
        if ("create".equals(op.getKind())) {
            var request = json.readValue(op.getContextJson(), ElectionCreateRequest.class);
            for (int slot = 0; slot < request.getCandidateIds().size(); slot++) {
                var candidate = candidates.findById(request.getCandidateIds().get(slot)).orElseThrow();
                candidate.setElectionId(op.getResourceId()); candidate.setSlotIndex(slot); candidates.saveAndFlush(candidate);
            }
        }
        if ("register".equals(op.getKind())) {
            var election = elections.findById(op.getResourceId()).orElseThrow();
            if (!election.isFirstBlockFetched()) {
                election.setFirstRegistrationBlockNumber(remote.blockNumber()); election.setFirstBlockFetched(true);
            }
            election.setLastRegistrationBlockNumber(remote.blockNumber()); elections.saveAndFlush(election);
        }
    }
}
