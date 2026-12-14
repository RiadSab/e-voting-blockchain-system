import { Group } from "@semaphore-protocol/group"
import { iface, provider } from "./config"

export class MerkleService {
  // The browser needs the original insertion order to reproduce the on-chain root.
  async getMembers(semaphoreAddress: string, groupId: string) {
    const logs = await provider.getLogs({
      address: semaphoreAddress,
      topics: iface.encodeFilterTopics("MemberAdded", [groupId]),
      fromBlock: 0,
      toBlock: "latest"
    })
    logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)

    const events = logs.map((log) => iface.parseLog(log)!.args)
    const commitments = events.map((args) => BigInt(args.identityCommitment))
    const group = new Group(commitments)
    const last = events.at(-1)
    if (last && BigInt(last.merkleTreeRoot) !== group.root) {
      throw new Error("Merkle root mismatch between computed group and on-chain root.")
    }
    return { root: group.root.toString(), members: commitments.map(String) }
  }
}
