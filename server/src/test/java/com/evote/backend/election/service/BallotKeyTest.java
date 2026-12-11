package com.evote.backend.election.service;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class BallotKeyTest {
    @Test void acceptsOnlyPointsOnTheCurve() {
        assertTrue(BallotKey.isOnCurve("0x1", "0x2"));
        assertFalse(BallotKey.isOnCurve("0x1", "0x3"));
        assertFalse(BallotKey.isOnCurve("0x0", "0x0"));
    }
}
