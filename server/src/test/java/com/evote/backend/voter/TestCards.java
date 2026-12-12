package com.evote.backend.voter;

import com.evote.backend.voter.card.IdCard;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.Base64;

/** A throwaway issuing authority for tests. */
public final class TestCards {
    public static final KeyPair AUTHORITY = generate();

    private TestCards() {}

    private static KeyPair generate() {
        try {
            return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String publicKey() {
        return Base64.getEncoder().encodeToString(AUTHORITY.getPublic().getEncoded());
    }

    public static IdCard card(String number, String born, String expires) {
        return sign(AUTHORITY, ("{\"documentNumber\":\"" + number + "\",\"surname\":\"TAZI\",\"givenNames\":\"OMAR\","
                + "\"nationality\":\"MAR\",\"dateOfBirth\":\"" + born + "\",\"expiryDate\":\"" + expires + "\"}")
                .getBytes(StandardCharsets.UTF_8));
    }

    public static IdCard sign(KeyPair authority, byte[] dg1) {
        try {
            var signature = Signature.getInstance("Ed25519");
            signature.initSign(authority.getPrivate());
            signature.update(dg1);
            var encoder = Base64.getEncoder();
            return new IdCard("evote-mock-cnie/v1", encoder.encodeToString(dg1), encoder.encodeToString(signature.sign()));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
