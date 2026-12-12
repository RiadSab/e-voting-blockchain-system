package com.evote.backend.voter.controller;

import com.evote.backend.voter.card.IdCard;
import com.evote.backend.voter.dto.CardCheckResponse;

import com.evote.backend.voter.dto.VoterRegistrationRequest;
import com.evote.backend.voter.service.VoterService;
import com.evote.backend.blockchain.remote.OperationStatus;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController @RequiredArgsConstructor
@RequestMapping("/api/voter/elections/{electionId}/registration")
@PreAuthorize("hasRole('VOTER')")
public class VoterController {
    private final VoterService voters;
    @PostMapping public ResponseEntity<OperationStatus> register(@PathVariable UUID electionId,
            @Valid @RequestBody VoterRegistrationRequest request, @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.accepted().body(voters.registerVoter(electionId,request,jwt.getSubject()));
    }
    @PostMapping("/card") public CardCheckResponse checkCard(@PathVariable UUID electionId,
            @Valid @RequestBody IdCard card, @AuthenticationPrincipal Jwt jwt) {
        return voters.checkCard(electionId, card, jwt.getSubject());
    }
    @GetMapping public OperationStatus status(@PathVariable UUID electionId, @AuthenticationPrincipal Jwt jwt) {
        return voters.registrationStatus(electionId,jwt.getSubject());
    }
}
