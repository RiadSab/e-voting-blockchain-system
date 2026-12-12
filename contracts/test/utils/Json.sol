// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {stdJson} from "forge-std/StdJson.sol";
import {CpProof, Point, SlotProof} from "../../src/SigmaVerifier.sol";

// Reads the JSON shapes written by crypto/ (0x-hex strings).
library Json {
    using stdJson for string;

    function point(string memory json, string memory path, string memory x, string memory y)
        internal
        pure
        returns (Point memory)
    {
        return Point(json.readUint(string.concat(path, ".", x)), json.readUint(string.concat(path, ".", y)));
    }

    function cp(string memory json, string memory path) internal pure returns (CpProof memory p) {
        p.a1x = json.readUint(string.concat(path, ".a1x"));
        p.a1y = json.readUint(string.concat(path, ".a1y"));
        p.a2x = json.readUint(string.concat(path, ".a2x"));
        p.a2y = json.readUint(string.concat(path, ".a2y"));
        p.c = json.readUint(string.concat(path, ".c"));
        p.z = json.readUint(string.concat(path, ".z"));
    }

    function slotProof(string memory json, string memory path) internal pure returns (SlotProof memory) {
        return SlotProof(cp(json, string.concat(path, ".b0")), cp(json, string.concat(path, ".b1")));
    }

    function at(string memory path, uint256 i) internal pure returns (string memory) {
        return string.concat(path, "[", vm_toString(i), "]");
    }

    function vm_toString(uint256 value) private pure returns (string memory out) {
        if (value == 0) return "0";
        uint256 digits;
        for (uint256 v = value; v != 0; v /= 10) digits++;
        bytes memory buffer = new bytes(digits);
        for (; value != 0; value /= 10) buffer[--digits] = bytes1(uint8(48 + value % 10));
        out = string(buffer);
    }
}
