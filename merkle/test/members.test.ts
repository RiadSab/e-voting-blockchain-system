import assert from "node:assert/strict"
import { test } from "node:test"
import { Group } from "@semaphore-protocol/group"
import { iface, provider } from "../src/config"
import { MerkleService } from "../src/service"

const address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"
const service = new MerkleService({} as any)

function chainReturns(members: bigint[], root: bigint) {
  const logs = members.map((member, i) => {
    const event = iface.getEvent("MemberAdded")!
    return { ...iface.encodeEventLog(event, [0, i, member, root]), blockNumber: i, index: 0, address }
  })
  // Reversed on purpose: the service must restore insertion order.
  provider.getLogs = async () => logs.reverse() as any
}

test("returns members in insertion order with their root", async () => {
  const members = [101n, 102n, 103n]
  const root = new Group(members).root
  chainReturns(members, root)
  assert.deepEqual(await service.getMembers(address, "0"), {
    root: root.toString(),
    members: ["101", "102", "103"]
  })
})

test("rejects a list that does not match the chain root", async () => {
  chainReturns([101n, 102n], 1n)
  await assert.rejects(service.getMembers(address, "0"), /root mismatch/)
})
