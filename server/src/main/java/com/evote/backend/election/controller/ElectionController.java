package com.evote.backend.election.controller;

import com.evote.backend.election.dto.ElectionDetailsDto;
import com.evote.backend.election.dto.ElectionSummaryDto;
import com.evote.backend.election.dto.RegisterCandidate;
import com.evote.backend.zk.merkle.dto.CreateSnapshotResponseDto;
import com.evote.backend.zk.merkle.dto.CreateSnapshotRequestDto;
import com.evote.backend.zk.merkle.dto.MerkleProofDto;
import com.evote.backend.zk.semaphore.dto.SemaphoreInputsDto;
import com.evote.backend.election.service.ElectionService;
import com.evote.backend.zk.merkle.service.MerkleClientService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/elections")
public class ElectionController {
    private final ElectionService electionService;
    private final MerkleClientService merkleClientService;

    // identityCommitment generated on client side using semaphore library from the seed provided by the user
    @GetMapping("/{electionId}/semaphore-inputs")
    public ResponseEntity<SemaphoreInputsDto> getSemaphoreInputs(@PathVariable UUID electionId, @RequestParam String identityCommitment) {

        SemaphoreInputsDto inputsDto = electionService.getSemaphoreInputs(electionId);
        MerkleProofDto merkleProofDto = merkleClientService.getMerkleProof(inputsDto.getSemaphoreAddress(), inputsDto.getGroupId(),identityCommitment);

        inputsDto.setSiblings(merkleProofDto.getSiblings());
        inputsDto.setPathIndices(merkleProofDto.getPathIndices());
        inputsDto.setLeafIndex(merkleProofDto.getLeafIndex());

        return ResponseEntity.ok(inputsDto);
    }



    @GetMapping("/open")
    public ResponseEntity<List<ElectionSummaryDto>> getOpenElections() {
        return ResponseEntity.ok(electionService.getOpenElections());
    }

    @GetMapping("/{electionId}")
    public ResponseEntity<ElectionDetailsDto> getElectionDetails(@PathVariable UUID electionId) {
        return ResponseEntity.ok(electionService.getElectionDetails(electionId));
    }


    // Build a snapshot after the on-chain registration window ends.
    @PostMapping("/{electionId}/snapshot")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<CreateSnapshotResponseDto> closeElection(@PathVariable UUID electionId) {
        CreateSnapshotRequestDto req = electionService.prepareSnapshot(electionId);
        CreateSnapshotResponseDto res = merkleClientService.createSnapshot(req);

        return ResponseEntity.ok(res);
    }

    @GetMapping("/all")
    public ResponseEntity<List<ElectionSummaryDto>> getAllElections() {
        return ResponseEntity.ok(electionService.getAllElections());
    }
}