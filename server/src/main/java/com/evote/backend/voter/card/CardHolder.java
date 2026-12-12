package com.evote.backend.voter.card;

import java.time.LocalDate;

public record CardHolder(String documentNumber, String surname, String givenNames, String nationality,
                         LocalDate dateOfBirth, LocalDate expiryDate) {}
