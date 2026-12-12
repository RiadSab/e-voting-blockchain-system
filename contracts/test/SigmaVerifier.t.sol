// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {CpProof, Point, SigmaVerifier, SlotProof} from "../src/SigmaVerifier.sol";
import {Json} from "./utils/Json.sol";

contract SigmaHarness {
    function slot(bytes memory ctx, uint256 i, Point memory pk, Point memory c1, Point memory c2, SlotProof calldata p)
        external
        view
        returns (bool)
    {
        return SigmaVerifier.verifySlot(ctx, i, pk, c1, c2, p);
    }

    function sum(bytes memory ctx, Point memory pk, Point memory c1, Point memory c2, CpProof calldata p)
        external
        view
        returns (bool)
    {
        return SigmaVerifier.verifySum(ctx, pk, c1, c2, p);
    }

    function decryption(
        bytes memory ctx,
        uint256 i,
        Point memory pk,
        Point memory c1,
        Point memory c2,
        Point memory share,
        CpProof calldata p
    ) external view returns (bool) {
        return SigmaVerifier.verifyDecryption(ctx, i, pk, c1, c2, share, p);
    }

    function fold(Point[] memory points) external view returns (Point memory total) {
        for (uint256 i; i < points.length; i++) total = SigmaVerifier.add(total, points[i]);
    }
}

/// Every proof in the golden vectors must pass, and every tampered copy must fail.
contract SigmaVerifierTest is Test {
    using stdJson for string;
    using Json for string;

    uint256 private constant R = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

    SigmaHarness private harness;
    string private vectors;
    bytes private ctx;
    Point private pk;

    struct Ballot {
        Point[] c1;
        Point[] c2;
        SlotProof[] slots;
        CpProof sum;
    }

    function setUp() public {
        harness = new SigmaHarness();
        vectors = vm.readFile("../crypto/vectors/vectors-v1.json");
        ctx = SigmaVerifier.context(
            vectors.readUint(".context.chainId"),
            vectors.readAddress(".context.electionAddress"),
            vectors.readUint(".context.electionId")
        );
        pk = vectors.point(".keypair.pk", "x", "y");
    }

    function _ballot(string memory path, uint256 n) private view returns (Ballot memory b) {
        b.c1 = new Point[](n);
        b.c2 = new Point[](n);
        b.slots = new SlotProof[](n);
        for (uint256 i; i < n; i++) {
            string memory slot = Json.at(string.concat(path, ".slots"), i);
            b.c1[i] = vectors.point(slot, "c1x", "c1y");
            b.c2[i] = vectors.point(slot, "c2x", "c2y");
            b.slots[i] = vectors.slotProof(Json.at(string.concat(path, ".orProofs"), i));
        }
        b.sum = vectors.cp(string.concat(path, ".sumProof"));
    }

    function _case(uint256 i) private view returns (Ballot memory) {
        string memory path = Json.at(".cases", i);
        return _ballot(string.concat(path, ".ballot"), vectors.readUint(string.concat(path, ".numCandidates")));
    }

    function _valid(Ballot memory b, bytes memory context, Point memory key) private view returns (bool) {
        for (uint256 i; i < b.c1.length; i++) {
            if (!harness.slot(context, i, key, b.c1[i], b.c2[i], b.slots[i])) return false;
        }
        return harness.sum(context, key, harness.fold(b.c1), harness.fold(b.c2), b.sum);
    }

    function test_every_vector_ballot_verifies() public view {
        for (uint256 i; i < 3; i++) {
            assertTrue(_valid(_case(i), ctx, pk));
        }
    }

    function test_rejects_a_changed_branch_challenge() public view {
        Ballot memory b = _case(1);
        b.slots[0].b0.c = addmod(b.slots[0].b0.c, 1, R);
        assertFalse(_valid(b, ctx, pk));
    }

    function test_rejects_a_changed_response() public view {
        Ballot memory b = _case(1);
        b.slots[2].b1.z = addmod(b.slots[2].b1.z, 1, R);
        assertFalse(_valid(b, ctx, pk));
    }

    function test_rejects_a_non_canonical_response() public view {
        Ballot memory b = _case(1);
        b.slots[0].b0.z += R;
        assertFalse(_valid(b, ctx, pk));
    }

    function test_rejects_a_changed_commitment() public view {
        Ballot memory b = _case(1);
        (b.slots[1].b0.a1x, b.slots[1].b0.a1y) = (1, 2);
        assertFalse(_valid(b, ctx, pk));
    }

    function test_rejects_swapped_slots() public view {
        Ballot memory b = _case(2);
        (b.c1[0], b.c1[1]) = (b.c1[1], b.c1[0]);
        (b.c2[0], b.c2[1]) = (b.c2[1], b.c2[0]);
        (b.slots[0], b.slots[1]) = (b.slots[1], b.slots[0]);
        assertFalse(_valid(b, ctx, pk));
    }

    function test_rejects_another_election_chain_or_key() public view {
        Ballot memory b = _case(0);
        address election = vectors.readAddress(".context.electionAddress");
        assertFalse(_valid(b, SigmaVerifier.context(1, election, 1), pk));
        assertFalse(_valid(b, SigmaVerifier.context(31337, address(this), 1), pk));
        assertFalse(_valid(b, SigmaVerifier.context(31337, election, 2), pk));
        assertFalse(_valid(b, ctx, SigmaVerifier.generator()));
    }

    function test_rejects_a_changed_sum_proof() public view {
        Ballot memory b = _case(0);
        b.sum.c = addmod(b.sum.c, 1, R);
        assertFalse(_valid(b, ctx, pk));
    }

    // Two ballots for slot 0 added together: each slot is still 0 or 1, but the sum is 2.
    function test_rejects_a_double_vote_inside_one_ballot() public view {
        Ballot memory a = _case(1);
        Ballot memory b = _case(0);
        Point[] memory c1 = new Point[](2);
        Point[] memory c2 = new Point[](2);
        for (uint256 i; i < 2; i++) {
            c1[i] = SigmaVerifier.add(a.c1[i], b.c1[i]);
            c2[i] = SigmaVerifier.add(a.c2[i], b.c2[i]);
        }
        assertFalse(harness.sum(ctx, pk, harness.fold(c1), harness.fold(c2), a.sum));
    }

    function test_rejects_a_point_off_the_curve() public {
        Ballot memory b = _case(0);
        b.c1[0].y += 1;
        assertFalse(_valid(b, ctx, pk));
        vm.expectRevert(SigmaVerifier.PrecompileFailed.selector);
        harness.fold(b.c1);
    }

    function test_vector_tally_decrypts_to_its_counts() public view {
        for (uint256 i; i < 3; i++) {
            (Point memory c1, Point memory c2, Point memory share, CpProof memory proof) = _tally(i);
            assertTrue(harness.decryption(ctx, i, pk, c1, c2, share, proof));
            uint256 count = vectors.readUint(Json.at(".tally.result.counts", i));
            assertTrue(SigmaVerifier.equals(SigmaVerifier.mul(SigmaVerifier.generator(), count), SigmaVerifier.sub(c2, share)));
        }
    }

    function test_rejects_a_wrong_share_or_another_candidate() public view {
        (Point memory c1, Point memory c2, Point memory share, CpProof memory proof) = _tally(0);
        assertFalse(harness.decryption(ctx, 1, pk, c1, c2, share, proof));
        assertFalse(harness.decryption(ctx, 0, pk, c1, c2, SigmaVerifier.add(share, SigmaVerifier.generator()), proof));
    }

    function _tally(uint256 i) private view returns (Point memory c1, Point memory c2, Point memory share, CpProof memory p) {
        string memory aggregate = Json.at(".tally.aggregate", i);
        c1 = vectors.point(aggregate, "c1x", "c1y");
        c2 = vectors.point(aggregate, "c2x", "c2y");
        share = vectors.point(Json.at(".tally.result.shares", i), "x", "y");
        p = vectors.cp(Json.at(".tally.result.proofs", i));
    }
}
