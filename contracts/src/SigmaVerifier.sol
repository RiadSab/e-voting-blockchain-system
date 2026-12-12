// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

struct Point {
    uint256 x;
    uint256 y;
}

// Commitments a1, a2, challenge c and response z of a Chaum-Pedersen proof.
struct CpProof {
    uint256 a1x;
    uint256 a1y;
    uint256 a2x;
    uint256 a2y;
    uint256 c;
    uint256 z;
}

// The two branches of a 0/1 proof: one is real, the other simulated.
struct SlotProof {
    CpProof b0;
    CpProof b1;
}

/// @notice Checks the ballot and tally proofs made by `crypto/` (protocol EVOTE/BN254/v1).
/// Every challenge is recomputed here, and each point goes through a precompile that rejects off-curve input.
library SigmaVerifier {
    uint256 internal constant P = 21888242871839275222246405745257275088696311157297823662689037894645226208583;
    uint256 internal constant R = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

    bytes32 internal constant TAG_OR = keccak256("EVOTE/BN254/OR/v1");
    bytes32 internal constant TAG_SUM = keccak256("EVOTE/BN254/SUM/v1");
    bytes32 internal constant TAG_DEC = keccak256("EVOTE/BN254/DEC/v1");

    error PrecompileFailed();

    function generator() internal pure returns (Point memory) {
        return Point(1, 2);
    }

    function context(uint256 chainId, address election, uint256 electionId) internal pure returns (bytes memory) {
        return abi.encodePacked(chainId, uint256(uint160(election)), electionId);
    }

    /// @notice A slot encrypts 0 or 1, without revealing which.
    function verifySlot(bytes memory ctx, uint256 slot, Point memory pk, Point memory c1, Point memory c2, SlotProof calldata p)
        internal
        view
        returns (bool)
    {
        if (!_inRange(p.b0) || !_inRange(p.b1)) return false;
        uint256 challenge = uint256(
            keccak256(
                bytes.concat(
                    abi.encodePacked(TAG_OR, ctx, slot, pk.x, pk.y, c1.x, c1.y, c2.x, c2.y),
                    abi.encodePacked(p.b0.a1x, p.b0.a1y, p.b0.a2x, p.b0.a2y, p.b1.a1x, p.b1.a1y, p.b1.a2x, p.b1.a2y)
                )
            )
        ) % R;
        if (addmod(p.b0.c, p.b1.c, R) != challenge) return false;
        return _holds(generator(), pk, c1, c2, p.b0) && _holds(generator(), pk, c1, sub(c2, generator()), p.b1);
    }

    /// @notice The slots, already added together into (c1, c2), encrypt exactly 1.
    function verifySum(bytes memory ctx, Point memory pk, Point memory c1, Point memory c2, CpProof calldata p)
        internal
        view
        returns (bool)
    {
        if (!_inRange(p)) return false;
        uint256 challenge = uint256(
            keccak256(abi.encodePacked(TAG_SUM, ctx, pk.x, pk.y, c1.x, c1.y, c2.x, c2.y, p.a1x, p.a1y, p.a2x, p.a2y))
        ) % R;
        return p.c == challenge && _holds(generator(), pk, c1, sub(c2, generator()), p);
    }

    /// @notice `share` equals sk·c1, where sk is the secret behind pk.
    function verifyDecryption(
        bytes memory ctx,
        uint256 candidate,
        Point memory pk,
        Point memory c1,
        Point memory c2,
        Point memory share,
        CpProof calldata p
    ) internal view returns (bool) {
        if (!_inRange(p)) return false;
        uint256 challenge = uint256(
            keccak256(
                bytes.concat(
                    abi.encodePacked(TAG_DEC, ctx, candidate, pk.x, pk.y, c1.x, c1.y, c2.x, c2.y),
                    abi.encodePacked(share.x, share.y, p.a1x, p.a1y, p.a2x, p.a2y)
                )
            )
        ) % R;
        return p.c == challenge && _holds(generator(), c1, pk, share, p);
    }

    function add(Point memory a, Point memory b) internal view returns (Point memory out) {
        uint256[4] memory input = [a.x, a.y, b.x, b.y];
        bool ok;
        assembly {
            ok := staticcall(gas(), 0x06, input, 0x80, out, 0x40)
        }
        if (!ok) revert PrecompileFailed();
    }

    function mul(Point memory a, uint256 scalar) internal view returns (Point memory out) {
        uint256[3] memory input = [a.x, a.y, scalar];
        bool ok;
        assembly {
            ok := staticcall(gas(), 0x07, input, 0x60, out, 0x40)
        }
        if (!ok) revert PrecompileFailed();
    }

    function sub(Point memory a, Point memory b) internal view returns (Point memory) {
        return add(a, Point(b.x, b.y == 0 ? 0 : P - b.y));
    }

    function equals(Point memory a, Point memory b) internal pure returns (bool) {
        return a.x == b.x && a.y == b.y;
    }

    function isValidKey(uint256 x, uint256 y) internal pure returns (bool) {
        if (x >= P || y >= P || (x == 0 && y == 0)) return false;
        return mulmod(y, y, P) == addmod(mulmod(mulmod(x, x, P), x, P), 3, P);
    }

    // base1·z == a1 + u·c and base2·z == a2 + v·c, with u = base1·w and v = base2·w for the same secret w.
    function _holds(Point memory base1, Point memory base2, Point memory u, Point memory v, CpProof calldata p)
        private
        view
        returns (bool)
    {
        return equals(mul(base1, p.z), add(Point(p.a1x, p.a1y), mul(u, p.c)))
            && equals(mul(base2, p.z), add(Point(p.a2x, p.a2y), mul(v, p.c)));
    }

    // Two encodings of one scalar would make proofs malleable.
    function _inRange(CpProof calldata p) private pure returns (bool) {
        return p.c < R && p.z < R;
    }
}
