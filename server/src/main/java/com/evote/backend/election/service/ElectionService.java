package com.evote.backend.election.service;

import com.evote.backend.blockchain.config.DeploymentsInfo;
import com.evote.backend.blockchain.remote.OperationStatus;
import com.evote.backend.blockchain.remote.TransactionCoordinator;
import com.evote.backend.candidate.repository.CandidateRepository;
import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.dto.ElectionView;
import com.evote.backend.election.entity.Election;
import com.evote.backend.election.mapper.ElectionMapper;
import com.evote.backend.election.repository.ElectionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ElectionService {
    private final TransactionCoordinator transactionCoordinator;
    private final DeploymentsInfo deploymentsInfo;
    private final ElectionRepository electionRepo;
    private final CandidateRepository candidateRepository;

    public OperationStatus createElection(ElectionCreateRequest request, UUID operationId) {
        if (request.getCandidateIds().stream().distinct().count() != request.getCandidateIds().size()
                || candidateRepository.findAllById(request.getCandidateIds()).size() != request.getCandidateIds().size())
            throw new IllegalArgumentException("Supply distinct existing candidate IDs");
        if (candidateRepository.findAllById(request.getCandidateIds()).stream()
                .anyMatch(c -> c.getElectionId() != null && !operationId.equals(c.getElectionId())))
            throw new IllegalArgumentException("Candidate already belongs to another election");
        if (!(request.getRegistrationStartTime() < request.getRegistrationEndTime()
                && request.getRegistrationEndTime() <= request.getStartTime() && request.getStartTime() < request.getEndTime()))
            throw new IllegalArgumentException("Invalid election time windows");
        if (request.getMetadataHash() == null || !request.getMetadataHash().matches("0x[0-9a-fA-F]{64}"))
            throw new IllegalArgumentException("metadataHash must be a bytes32 hex digest");
        var payload = new java.util.LinkedHashMap<String, String>();
        payload.put("ipfsCid", request.getIpfsCid()); payload.put("metadataHash", request.getMetadataHash());
        payload.put("pkx", request.getPkx()); payload.put("pky", request.getPky());
        payload.put("registrationStartTime", request.getRegistrationStartTime().toString());
        payload.put("registrationEndTime", request.getRegistrationEndTime().toString());
        payload.put("startTime", request.getStartTime().toString()); payload.put("endTime", request.getEndTime().toString());
        payload.put("candidatesCount", Integer.toString(request.getCandidateIds().size()));
        payload.put("tallyVerifier", request.getTallyVerifier() == null ? request.getElectoralAuthority() : request.getTallyVerifier());
        payload.put("electionAuthority", request.getElectoralAuthority());
        return transactionCoordinator.submit(operationId, "create", operationId, "/internal/elections", payload, request);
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
