package com.evote.backend.candidate.controller;

import com.evote.backend.candidate.dto.CandidateView;
import com.evote.backend.candidate.service.CandidateService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/candidates")
public class AdminCandidateController {
    private final CandidateService candidates;

    public record CreateCandidate(@NotBlank @Size(max = 100) String firstName,
                                  @NotBlank @Size(max = 100) String lastName,
                                  @Size(max = 100) String partyName) {}

    @GetMapping
    public List<CandidateView> list() {
        return candidates.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CandidateView create(@RequestHeader("Idempotency-Key") UUID key, @Valid @RequestBody CreateCandidate request) {
        return candidates.create(key, request.firstName(), request.lastName(), request.partyName());
    }
}
