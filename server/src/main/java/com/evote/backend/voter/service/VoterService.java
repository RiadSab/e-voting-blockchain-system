package com.evote.backend.voter.service;

import com.evote.backend.blockchain.remote.OperationStatus;
import com.evote.backend.blockchain.remote.TransactionCoordinator;
import com.evote.backend.election.entity.Election;
import com.evote.backend.election.repository.ElectionRepository;
import com.evote.backend.shared.mapper.SharedMapper;
import com.evote.backend.voter.card.*;
import com.evote.backend.voter.dto.CardCheckResponse;
import com.evote.backend.voter.dto.VoterRegistrationRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class VoterService {
    private final TransactionCoordinator transactions;
    private final ElectionRepository elections;
    private final CardVerifier verifier;
    private final CardHasher hasher;
    private final CardRegistrationRepository cards;
    private final Clock clock;

    private UUID registrationId(UUID electionId, String subject) {
        return UUID.nameUUIDFromBytes(("registration:" + electionId + ":" + subject).getBytes(StandardCharsets.UTF_8));
    }

    private record CheckedCard(Election election, CardHolder holder, String hash) {}

    private CheckedCard check(UUID electionId, IdCard card, String subject) {
        var election = elections.findById(electionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Election not found"));
        var holder = verifier.verify(card);
        CardRules.check(holder, election, clock.instant());
        var hash = hasher.hash(electionId, holder.documentNumber());
        cards.findByElectionIdAndCardHash(electionId, hash).filter(r -> !r.getUserSub().equals(subject)).ifPresent(r -> {
            throw new CardRejectedException("CARD_ALREADY_USED", HttpStatus.CONFLICT,
                    "This card was already used to register for this election.");
        });
        cards.findByElectionIdAndUserSub(electionId, subject).filter(r -> !r.getCardHash().equals(hash)).ifPresent(r -> {
            throw new CardRejectedException("ACCOUNT_HAS_CARD", HttpStatus.CONFLICT,
                    "This account already registered with another card.");
        });
        return new CheckedCard(election, holder, hash);
    }

    /** Lets the voter know before writing down a passphrase. Changes nothing. */
    public CardCheckResponse checkCard(UUID electionId, IdCard card, String subject) {
        var holder = check(electionId, card, subject).holder();
        return new CardCheckResponse(holder.givenNames(), holder.surname());
    }

    public OperationStatus registerVoter(UUID electionId, VoterRegistrationRequest request, String subject) {
        if (!request.identityCommitment().matches("[0-9]{1,78}|0x[0-9a-fA-F]{1,64}"))
            throw new IllegalArgumentException("Invalid identity commitment");
        var checked = check(electionId, request.card(), subject);
        if (cards.findByElectionIdAndUserSub(electionId, subject).isEmpty()) {
            var registration = new CardRegistration();
            registration.setElectionId(electionId);
            registration.setCardHash(checked.hash());
            registration.setUserSub(subject);
            try {
                cards.saveAndFlush(registration);
            } catch (DataIntegrityViolationException e) {
                throw new CardRejectedException("CARD_ALREADY_USED", HttpStatus.CONFLICT,
                        "This card was already used to register for this election.");
            }
        }
        String commitment = SharedMapper.toBigInt(request.identityCommitment(), "identityCommitment").toString();
        return transactions.submit(registrationId(electionId, subject), "register", electionId,
                "/internal/elections/" + checked.election().getContractAddress() + "/registrations",
                Map.of("identityCommitment", commitment), Map.of());
    }

    public OperationStatus registrationStatus(UUID electionId, String subject) {
        return transactions.status(registrationId(electionId, subject));
    }
}
