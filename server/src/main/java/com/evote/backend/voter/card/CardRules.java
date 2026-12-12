package com.evote.backend.voter.card;

import com.evote.backend.election.entity.Election;
import org.springframework.http.HttpStatus;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

public final class CardRules {
    private CardRules() {}

    /** The card must be valid today, and its holder old enough on the day voting opens. */
    public static void check(CardHolder holder, Election election, Instant now) {
        if (holder.expiryDate().isBefore(LocalDate.ofInstant(now, ZoneOffset.UTC))) {
            throw new CardRejectedException("CARD_EXPIRED", HttpStatus.UNPROCESSABLE_ENTITY, "This card has expired.");
        }
        LocalDate votingDay = LocalDate.ofInstant(Instant.ofEpochSecond(election.getStartTime()), ZoneOffset.UTC);
        if (holder.dateOfBirth().plusYears(election.getMinimumAge()).isAfter(votingDay)) {
            throw new CardRejectedException("TOO_YOUNG", HttpStatus.FORBIDDEN,
                    "You must be " + election.getMinimumAge() + " or older when voting opens.");
        }
    }
}
