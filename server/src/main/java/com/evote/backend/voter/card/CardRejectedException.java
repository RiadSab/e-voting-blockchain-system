package com.evote.backend.voter.card;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class CardRejectedException extends RuntimeException {
    private final String code;
    private final HttpStatus status;

    public CardRejectedException(String code, HttpStatus status, String message) {
        super(message);
        this.code = code;
        this.status = status;
    }

    static CardRejectedException invalid() {
        return new CardRejectedException("CARD_INVALID", HttpStatus.UNPROCESSABLE_ENTITY,
                "This card could not be verified. It may be damaged or altered.");
    }
}
