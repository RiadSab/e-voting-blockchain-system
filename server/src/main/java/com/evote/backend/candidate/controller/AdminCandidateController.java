package com.evote.backend.candidate.controller;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.candidate.service.CandidateService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController @RequiredArgsConstructor
@RequestMapping("/api/admin/candidates")
public class AdminCandidateController {
    private final CandidateService candidates;
    public record CreateCandidate(@NotBlank String firstName, @NotBlank String lastName,
                                  String partyName, String partyId, String manifestCid) {}
    @PostMapping public ResponseEntity<Candidate> create(@Valid @RequestBody CreateCandidate request) {
        return ResponseEntity.status(201).body(candidates.create(request.firstName(),request.lastName(),
                request.partyName(),request.partyId(),request.manifestCid()));
    }
}
