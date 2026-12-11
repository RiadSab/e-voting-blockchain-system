package com.evote.backend.candidate.service;

import com.evote.backend.candidate.dto.CandidateView;
import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.candidate.repository.CandidateRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import java.util.List;

@Service
@RequiredArgsConstructor
public class CandidateService {
    private final CandidateRepository candidates;

    public List<CandidateView> list() {
        return candidates.findAllByOrderByCreatedAtDesc().stream().map(CandidateView::of).toList();
    }

    public CandidateView create(String firstName, String lastName, String partyName) {
        var candidate = new Candidate();
        candidate.setFirstName(firstName.strip());
        candidate.setLastName(lastName.strip());
        candidate.setPartyName(partyName == null ? "" : partyName.strip());
        return CandidateView.of(candidates.save(candidate));
    }
}
