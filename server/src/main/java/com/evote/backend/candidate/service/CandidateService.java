package com.evote.backend.candidate.service;

import com.evote.backend.candidate.dto.CandidateView;
import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.candidate.repository.CandidateRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CandidateService {
    private final CandidateRepository candidates;

    public List<CandidateView> list() {
        return candidates.findAllByOrderByCreatedAtDesc().stream().map(CandidateView::of).toList();
    }

    public CandidateView create(UUID key, String firstName, String lastName, String partyName) {
        var candidate = new Candidate();
        candidate.setCreationKey(key);
        candidate.setFirstName(firstName.strip());
        candidate.setLastName(lastName.strip());
        candidate.setPartyName(partyName == null ? "" : partyName.strip());
        var earlier = candidates.findByCreationKey(key);
        if (earlier.isPresent()) return CandidateView.of(sameRequest(earlier.get(), candidate));
        try {
            return CandidateView.of(candidates.saveAndFlush(candidate));
        } catch (DataIntegrityViolationException e) {
            // Another copy of the same request won the race.
            return CandidateView.of(sameRequest(candidates.findByCreationKey(key).orElseThrow(), candidate));
        }
    }

    private static Candidate sameRequest(Candidate earlier, Candidate request) {
        if (!Objects.equals(earlier.getFirstName(), request.getFirstName()) || !Objects.equals(earlier.getLastName(), request.getLastName())
                || !Objects.equals(earlier.getPartyName(), request.getPartyName())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Idempotency key already used with a different request");
        }
        return earlier;
    }
}
