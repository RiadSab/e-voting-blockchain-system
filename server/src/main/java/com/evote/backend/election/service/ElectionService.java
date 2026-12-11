package com.evote.backend.election.service;

import com.evote.backend.blockchain.config.DeploymentsInfo;
import com.evote.backend.blockchain.contract.Semaphore;
import com.evote.backend.shared.enums.ElectionStatus;
import com.evote.backend.zk.merkle.dto.CreateSnapshotRequestDto;
import com.evote.backend.zk.semaphore.dto.SemaphoreInputsDto;
import com.evote.backend.election.dto.*;
import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.election.entity.Election;
import com.evote.backend.blockchain.factory.ContractLoader;
import static  com.evote.backend.shared.mapper.SharedMapper.toBigInt;
import static com.evote.backend.election.mapper.ElectionMapper.toElectionDetailsDto;
import static com.evote.backend.election.mapper.ElectionMapper.toElectionEntity;
import static com.evote.backend.election.mapper.ElectionMapper.toElectionSummaryDto;

import com.evote.backend.candidate.repository.CandidateRepository;
import com.evote.backend.election.repository.ElectionRepository;
import com.evote.backend.blockchain.service.BlockchainViewService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.math.BigInteger;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ElectionService {

    private final BlockchainViewService viewService;
    private final com.evote.backend.blockchain.remote.TransactionCoordinator transactionCoordinator;
    private final ContractLoader contractLoader;
    private final DeploymentsInfo deploymentsInfo;


    private final ElectionRepository electionRepo;
    private final CandidateRepository candidateRepository;

    //TODO
    // seems redundant, if the merkle-service will provide the siblings...,
    // maybe he can also provide semaphoreAddress and groupId
    // for now, I will use them both
    // we will keep the fields marked as null, because we can later switch to full use of merkle-service here
    // it is hard, maybe I can implement a small library to do the work
    public SemaphoreInputsDto getSemaphoreInputs(UUID electionId)  {

        String electionAddress = electionRepo.findContractAddressById(electionId)
                .orElseThrow(() -> new IllegalArgumentException("Election not found"));

        com.evote.backend.blockchain.contract.Election election = contractLoader.loadElectionContract(electionAddress);

        String semaphoreAddress = viewService.callView("semaphoreAddress", election::semaphore);

        String groupId = viewService.callView("semaphoreGroupId", election::semaphoreGroupId).toString();

        Semaphore semaphore = contractLoader.loadSemaphoreContract(semaphoreAddress);

        String merkleTreeDepth = viewService.callView("getMerkleTreeDepth", () ->
                semaphore.getMerkleTreeDepth(new BigInteger(groupId))).toString();

        String merkleTreeRoot = viewService.callView("getMerkleTreeRoot", () ->
                semaphore.getMerkleTreeRoot(new BigInteger(groupId))).toString();

        return new SemaphoreInputsDto(
                semaphoreAddress,
                groupId,
                merkleTreeDepth,
                merkleTreeRoot, null, null, null // siblings, pathIndices, leafIndex to be filled by Merkle service
        );
    }


    public com.evote.backend.blockchain.remote.OperationStatus createElection(ElectionCreateRequest request, UUID operationId) {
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

    public List<ElectionSummaryDto> getOpenElections() {
        List<Election> elections = electionRepo.findByClosedFalseOrderByCreatedAtDesc();
        return elections.stream()
                .map(e -> toElectionSummaryDto(e))
                .toList();
    }

    public ElectionDetailsDto getElectionDetails(UUID electionId) {
        Optional<Election> electionOpt = electionRepo.findById(electionId);
        if (electionOpt.isEmpty()) {
            throw new IllegalArgumentException("Election not found: " + electionId);
        }
        Election election = electionOpt.get();
        return toElectionDetailsDto(election);
    }

    public CreateSnapshotRequestDto prepareSnapshot(UUID electionId) {
        Election entity = electionRepo.findById(electionId).orElseThrow(() -> new IllegalArgumentException("Election not found"));
        if (entity.getRegistrationEndTime() == null || java.time.Instant.now().getEpochSecond() <= entity.getRegistrationEndTime())
            throw new IllegalArgumentException("Registration is still open");
        if (!entity.isFirstBlockFetched()) throw new IllegalArgumentException("No confirmed registrations yet");
        var semaphore = contractLoader.loadSemaphoreContract(deploymentsInfo.getSemaphoreAddress());
        String depth = viewService.callView("getMerkleTreeDepth", () -> semaphore.getMerkleTreeDepth(BigInteger.valueOf(entity.getSemaphoreGroupId()))).toString();
        return new CreateSnapshotRequestDto(deploymentsInfo.getSemaphoreAddress(), entity.getSemaphoreGroupId().toString(),
                depth, entity.getFirstRegistrationBlockNumber(), entity.getLastRegistrationBlockNumber());
    }

    public List<ElectionSummaryDto> getAllElections() {
        List<Election> elections = electionRepo.findAllByOrderByCreatedAtDesc();
        return elections.stream()
                .map(e -> toElectionSummaryDto(e))
                .toList();
    }
}