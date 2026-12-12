package com.evote.backend.voter.card;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/** Passive authentication: the holder data counts only if the issuing authority signed these exact bytes. */
@Component
public class CardVerifier {
    static final String FORMAT = "evote-mock-cnie/v1";

    private final PublicKey issuer;
    private final ObjectMapper json;

    public CardVerifier(@Value("${cnie.issuer-public-key}") String issuerKey, ObjectMapper json) throws GeneralSecurityException {
        this.issuer = KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(issuerKey)));
        this.json = json;
    }

    public CardHolder verify(IdCard card) {
        if (!FORMAT.equals(card.format())) throw CardRejectedException.invalid();
        try {
            byte[] data = Base64.getDecoder().decode(card.dg1());
            var signature = Signature.getInstance("Ed25519");
            signature.initVerify(issuer);
            signature.update(data);
            if (!signature.verify(Base64.getDecoder().decode(card.signature()))) throw CardRejectedException.invalid();
            var holder = json.readValue(data, CardHolder.class);
            if (holder.documentNumber() == null || !holder.documentNumber().matches("[A-Z0-9]{5,12}")
                    || holder.dateOfBirth() == null || holder.expiryDate() == null) {
                throw CardRejectedException.invalid();
            }
            return holder;
        } catch (IllegalArgumentException | GeneralSecurityException | tools.jackson.core.JacksonException e) {
            throw CardRejectedException.invalid();
        }
    }
}
