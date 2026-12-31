// Test name server: every name it is asked about lives on this computer, and there is no other address to try.
import dgram from "node:dgram"
export const startDns = (port = 5399) => new Promise((ok, no) => {
  const s = dgram.createSocket("udp4"), seen = []
  s.on("error", no).on("message", (q, from) => {
    let i = 12; const name = []; while (q[i]) { name.push(q.subarray(i + 1, i + 1 + q[i]).toString()); i += q[i] + 1 }
    const type = q.readUInt16BE(i + 1), question = q.subarray(12, i + 5), head = Buffer.alloc(12)
    q.copy(head, 0, 0, 2); head.writeUInt16BE(0x8580, 2); head.writeUInt16BE(1, 4); head.writeUInt16BE(type === 1 ? 1 : 0, 6)
    if (seen.length < 60) seen.push(`${name.join(".")} ${type}`)
    s.send(Buffer.concat([head, question, ...(type === 1 ? [Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, 127, 0, 0, 1])] : [])]), from.port, from.address)
  }).bind(port, "127.0.0.1", () => ok({ seen, close: () => s.close() }))
})
