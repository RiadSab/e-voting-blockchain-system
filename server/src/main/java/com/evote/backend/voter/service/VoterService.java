package com.evote.backend.voter.service;

import com.evote.backend.blockchain.remote.OperationStatus;
import com.evote.backend.blockchain.remote.TransactionCoordinator;
import com.evote.backend.election.repository.ElectionRepository;
import com.evote.backend.voter.dto.VoterRegistrationRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;

@Service @RequiredArgsConstructor
public class VoterService {
    private final TransactionCoordinator transactions;
    private final ElectionRepository elections;
    private UUID registrationId(UUID electionId, String subject) {
        return UUID.nameUUIDFromBytes(("registration:" + electionId + ":" + subject).getBytes(StandardCharsets.UTF_8));
    }
    public OperationStatus registerVoter(UUID electionId, VoterRegistrationRequest request, String subject) {
        var election = elections.findById(electionId).orElseThrow(() -> new IllegalArgumentException("Election not found"));
        if (request.getIdentityCommitment() == null || !request.getIdentityCommitment().matches("[0-9]{1,78}|0x[0-9a-fA-F]{1,64}"))
            throw new IllegalArgumentException("Invalid identity commitment");
        String commitment = com.evote.backend.shared.mapper.SharedMapper.toBigInt(request.getIdentityCommitment(), "identityCommitment").toString();
        return transactions.submit(registrationId(electionId,subject), "register", electionId,
                "/internal/elections/" + election.getContractAddress() + "/registrations",
                Map.of("identityCommitment", commitment), Map.of());
    }
    public OperationStatus registrationStatus(UUID electionId, String subject) {
        return transactions.status(registrationId(electionId,subject));
    }
}
