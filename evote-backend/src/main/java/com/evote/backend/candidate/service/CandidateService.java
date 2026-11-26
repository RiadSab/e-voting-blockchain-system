package com.evote.backend.candidate.service;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.candidate.repository.CandidateRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service @RequiredArgsConstructor
public class CandidateService {
    private final CandidateRepository candidates;
    public Candidate create(String firstName, String lastName, String partyName, String partyId, String manifestCid) {
        var candidate=new Candidate(); candidate.setFirstName(firstName); candidate.setLastName(lastName);
        candidate.setPartyName(partyName); candidate.setPartyId(partyId); candidate.setManifestCid(manifestCid);
        return candidates.save(candidate);
    }
}
