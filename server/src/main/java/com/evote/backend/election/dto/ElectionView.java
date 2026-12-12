package com.evote.backend.election.dto;

import com.evote.backend.candidate.dto.CandidateView;
import java.util.List;
import java.util.UUID;

// Everything the browser needs to register, vote and verify.
public record ElectionView(UUID id, String title, String description,
                           String chainId, String onChainId, String contractAddress,
                           String semaphoreAddress, String semaphoreGroupId,
                           String publicKeyX, String publicKeyY,
                           String metadataCid, String metadataHash,
                           Long registrationStart, Long registrationEnd, Long votingStart, Long votingEnd, Integer minimumAge,
                           List<CandidateView> candidates) {}
