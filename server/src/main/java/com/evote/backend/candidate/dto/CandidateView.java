package com.evote.backend.candidate.dto;

import com.evote.backend.candidate.entity.Candidate;
import java.util.UUID;

public record CandidateView(UUID id, String firstName, String lastName, String partyName,
                            Integer slot, UUID electionId) {
    public static CandidateView of(Candidate c) {
        return new CandidateView(c.getId(), c.getFirstName(), c.getLastName(), c.getPartyName(),
                c.getSlotIndex(), c.getElectionId());
    }
}
