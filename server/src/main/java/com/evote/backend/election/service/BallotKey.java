package com.evote.backend.election.service;

import java.math.BigInteger;

// Rejects keys that would make every ballot undecryptable.
final class BallotKey {
    private static final BigInteger P = new BigInteger("21888242871839275222246405745257275088696311157297823662689037894645226208583");

    private BallotKey() {}

    static boolean isOnCurve(String xHex, String yHex) {
        var x = new BigInteger(xHex.substring(2), 16);
        var y = new BigInteger(yHex.substring(2), 16);
        return x.compareTo(P) < 0 && y.compareTo(P) < 0
                && y.multiply(y).mod(P).equals(x.pow(3).add(BigInteger.valueOf(3)).mod(P));
    }
}
