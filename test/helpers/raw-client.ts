import net from "node:net";

/**
 * 테스트용 TCP 클라이언트 (바이트)
 * 서버에 연결해서 data를 그대로 보낸 뒤 보내는 쪽을 닫고(FIN), 연결이 닫힐 때까지 받은 바이트를 그대로 돌려준다.
 * UTF-8로 해석할 수 없는 바이트를 주고받을 때 쓴다.
 *
 * 보내는 쪽을 닫는 이유: 서버가 응답 뒤에 연결을 유지해도(keep-alive) "더 보낼 요청이 없다"는 걸 알려서
 * 서버가 남은 응답을 보내고 연결을 닫게 한다.
 */
export function sendRawBytes(port: number, data: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = net.connect({ port, host: "127.0.0.1" }, () => {
      socket.end(data);
    });

    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("close", () => resolve(Buffer.concat(chunks)));
    socket.on("error", reject);
  });
}

/**
 * 테스트용 TCP 클라이언트
 * 서버에 연결해서 data를 그대로 보낸 뒤 보내는 쪽을 닫고(FIN), 연결이 닫힐 때까지 받은 바이트를 문자열로 돌려준다.
 */
export async function sendRaw(port: number, data: string): Promise<string> {
  const response = await sendRawBytes(port, Buffer.from(data));
  return response.toString("utf8");
}
