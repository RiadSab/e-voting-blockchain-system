package com.evote.backend.voter;

import com.evote.backend.election.entity.Election;
import com.evote.backend.voter.card.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

class CardCheckTest {
    private final CardVerifier verifier = new CardVerifier(TestCards.publicKey(), new ObjectMapper());

    CardCheckTest() throws Exception {}

    private static String code(Runnable check) {
        return assertThrows(CardRejectedException.class, check::run).getCode();
    }

    @Test void readsACardSignedByTheAuthority() {
        var holder = verifier.verify(TestCards.card("CD730551", "1987-07-21", "2029-09-09"));
        assertEquals("CD730551", holder.documentNumber());
        assertEquals(LocalDate.of(1987, 7, 21), holder.dateOfBirth());
    }

    @Test void refusesACardChangedAfterSigning() {
        var card = TestCards.card("CD730551", "2010-07-21", "2029-09-09");
        var changed = new String(Base64.getDecoder().decode(card.dg1()), StandardCharsets.UTF_8).replace("2010", "1990");
        var forged = new IdCard(card.format(), Base64.getEncoder().encodeToString(changed.getBytes(StandardCharsets.UTF_8)), card.signature());
        assertEquals("CARD_INVALID", code(() -> verifier.verify(forged)));
    }

    @Test void refusesACardFromAnotherAuthority() throws Exception {
        var other = java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        var card = TestCards.sign(other, "{\"documentNumber\":\"CD730551\"}".getBytes(StandardCharsets.UTF_8));
        assertEquals("CARD_INVALID", code(() -> verifier.verify(card)));
    }

    @Test void refusesUnreadableInput() {
        var card = TestCards.card("CD730551", "1987-07-21", "2029-09-09");
        assertEquals("CARD_INVALID", code(() -> verifier.verify(new IdCard("other", card.dg1(), card.signature()))));
        assertEquals("CARD_INVALID", code(() -> verifier.verify(new IdCard(card.format(), "%%%", card.signature()))));
        assertEquals("CARD_INVALID", code(() -> verifier.verify(TestCards.card("bad number!", "1987-07-21", "2029-09-09"))));
    }

    @Test void appliesExpiryAndAgeAtTheRightDates() {
        var election = new Election();
        election.setMinimumAge(18);
        election.setStartTime(Instant.parse("2027-03-01T09:00:00Z").getEpochSecond());
        var now = Instant.parse("2027-02-01T00:00:00Z");
        var check = (java.util.function.BiConsumer<String, String>) (born, expires) ->
                CardRules.check(verifier.verify(TestCards.card("CD730551", born, expires)), election, now);

        check.accept("2009-03-01", "2030-01-01");
        assertEquals("TOO_YOUNG", code(() -> check.accept("2009-03-02", "2030-01-01")));
        assertEquals("CARD_EXPIRED", code(() -> check.accept("1990-01-01", "2027-01-31")));
        check.accept("1990-01-01", "2027-02-01");
    }
}
