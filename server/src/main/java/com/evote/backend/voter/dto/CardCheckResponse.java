package com.evote.backend.voter.dto;

/** Shown back to the voter, so they can see which card the server read. */
public record CardCheckResponse(String givenNames, String surname) {}
