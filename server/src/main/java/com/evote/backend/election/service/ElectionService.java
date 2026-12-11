package com.evote.backend.election.service;

import com.evote.backend.blockchain.config.DeploymentsInfo;
import com.evote.backend.blockchain.factory.ContractLoader;
import com.evote.backend.blockchain.remote.OperationStatus;
import com.evote.backend.blockchain.remote.TransactionCoordinator;
import com.evote.backend.blockchain.service.BlockchainViewService;
import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.candidate.repository.CandidateRepository;
import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.dto.ElectionDraft;
import com.evote.backend.election.dto.ElectionView;
import com.evote.backend.election.entity.Election;
import com.evote.backend.election.mapper.ElectionMapper;
import com.evote.backend.election.metadata.MetadataService;
import com.evote.backend.election.repository.ElectionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ElectionService {
    private final TransactionCoordinator transactionCoordinator;
    private final DeploymentsInfo deploymentsInfo;
    private final MetadataService metadataService;
    private final BlockchainViewService viewService;
    private final ContractLoader contracts;
    private final ElectionRepository electionRepo;
    private final CandidateRepository candidateRepository;

    public OperationStatus create(ElectionCreateRequest request, UUID operationId) {
        if (!BallotKey.isOnCurve(request.publicKeyX(), request.publicKeyY()))
            throw new IllegalArgumentException("The public key is not a valid BN254 point");
        var candidates = orderedCandidates(request.candidateIds(), operationId);
        var metadata = metadataService.pin(request, candidates, deploymentsInfo.getChainId());
        String authority = viewService.callView("electoralAuthority", () -> contracts.loadFactory().electoralAuthority());

        var payload = new LinkedHashMap<String, String>();
        payload.put("ipfsCid", metadata.cid());
        payload.put("metadataHash", metadata.hash());
        payload.put("pkx", request.publicKeyX());
        payload.put("pky", request.publicKeyY());
        payload.put("registrationStartTime", request.registrationStart().toString());
        payload.put("registrationEndTime", request.registrationEnd().toString());
        payload.put("startTime", request.votingStart().toString());
        payload.put("endTime", request.votingEnd().toString());
        payload.put("candidatesCount", Integer.toString(candidates.size()));
        payload.put("tallyVerifier", authority);
        payload.put("electionAuthority", authority);
        return transactionCoordinator.submit(operationId, "create", operationId, "/internal/elections",
                payload, new ElectionDraft(request, metadata));
    }

    private List<Candidate> orderedCandidates(List<UUID> ids, UUID electionId) {
        var byId = candidateRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(Candidate::getId, Function.identity()));
        if (byId.size() != ids.size())
            throw new IllegalArgumentException("Choose distinct existing candidates");
        if (byId.values().stream().anyMatch(c -> c.getElectionId() != null && !c.getElectionId().equals(electionId)))
            throw new IllegalArgumentException("A candidate already belongs to another election");
        return ids.stream().map(byId::get).toList();
    }

    @Transactional(readOnly = true)
    public List<ElectionView> list() {
        return electionRepo.findAllByOrderByCreatedAtDesc().stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public ElectionView get(UUID id) {
        return electionRepo.findById(id).map(this::view)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Election not found"));
    }

    private ElectionView view(Election election) {
        return ElectionMapper.toView(election, deploymentsInfo.getChainId(), deploymentsInfo.getSemaphoreAddress());
    }
}
