package com.evote.backend.blockchain.remote;

import com.evote.backend.election.dto.ElectionDraft;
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
            if ("failed".equals(op.getState())) {
                restart(op, path, body, contextJson);
            } else if (!body.equals(op.getPayload()) || !contextJson.equals(op.getContextJson()) || !path.equals(op.getPath())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Idempotency key already used with a different request");
            }
        } else {
            op = new ChainOperation(); op.setId(id); op.setKind(kind); op.setPath(path);
            op.setResourceId(resourceId); op.setPayload(body); op.setContextJson(contextJson);
            operations.saveAndFlush(op);
        }
        reconcile(op);
        return OperationStatus.of(operations.findById(id).orElseThrow());
    }
    // A failed operation changed nothing on chain, so sending it again, even with new data, is safe.
    private void restart(ChainOperation op, String path, String body, String contextJson) {
        op.setAttempt(attempt(op) + 1);
        op.setPath(path);
        op.setPayload(body);
        op.setContextJson(contextJson);
        op.setState("queued");
        op.setRemoteId(null);
        op.setTransactionHash(null);
        op.setBlockNumber(null);
        op.setErrorCode(null);
        op.setErrorMessage(null);
        operations.saveAndFlush(op);
    }

    private static int attempt(ChainOperation op) {
        return op.getAttempt() == null ? 0 : op.getAttempt();
    }

    static String remoteKey(ChainOperation op) {
        return attempt(op) == 0 ? op.getId().toString() : op.getId() + "-" + attempt(op);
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
            remote = op.getRemoteId() == null ? client.submit(op.getPath(), remoteKey(op), op.getPayload()) : client.get(op.getRemoteId());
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
        if (!"create".equals(op.getKind())) return;
        var draft = json.readValue(op.getContextJson(), ElectionDraft.class);
        if (!elections.existsById(op.getResourceId()))
            elections.saveAndFlush(ElectionMapper.toEntity(op.getResourceId(), draft, remote.result()));
        // Runs on every retry, so a crash after saving the election still links its candidates.
        var ids = draft.request().candidateIds();
        for (int slot = 0; slot < ids.size(); slot++) {
            var candidate = candidates.findById(ids.get(slot)).orElseThrow();
            candidate.setElectionId(op.getResourceId());
            candidate.setSlotIndex(slot);
            candidates.saveAndFlush(candidate);
        }
    }
}
