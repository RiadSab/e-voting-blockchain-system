package com.evote.backend.voter.card;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.UUID;

/** A keyed hash, so a leaked table cannot be matched against known card numbers. */
@Component
public class CardHasher {
    private final SecretKeySpec key;

    public CardHasher(@Value("${cnie.hash-key}") String key) {
        if (key.length() < 32) throw new IllegalArgumentException("cnie.hash-key must have at least 32 characters");
        this.key = new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    public String hash(UUID electionId, String documentNumber) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal((electionId + ":" + documentNumber).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
