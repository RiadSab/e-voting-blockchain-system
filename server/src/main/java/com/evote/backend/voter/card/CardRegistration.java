package com.evote.backend.voter.card;

import com.evote.backend.shared.base.BaseEntityUuid;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.UUID;

/** Which card registered for an election. The card number is kept only as a keyed hash. */
@EqualsAndHashCode(callSuper = true)
@Data
@Entity
@Table(name = "card_registrations", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"electionId", "cardHash"}),
        @UniqueConstraint(columnNames = {"electionId", "userSub"})})
public class CardRegistration extends BaseEntityUuid {
    private UUID electionId;
    private String cardHash;
    private String userSub;
}
