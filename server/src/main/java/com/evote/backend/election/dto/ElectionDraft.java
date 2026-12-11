package com.evote.backend.election.dto;

import com.evote.backend.election.metadata.PinnedMetadata;

// Saved with the chain operation, then turned into an Election once confirmed.
public record ElectionDraft(ElectionCreateRequest request, PinnedMetadata metadata) {}
