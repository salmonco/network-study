import net, { type AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { createServer } from "../src/server.ts";
import { sendRaw, sendRawBytes } from "./helpers/raw-client.ts";
import { sendChunks } from "./helpers/chunked-client.ts";

describe("HTTP Server - 요청 헤더 검증", () => {
  let server: net.Server | undefined;

  beforeEach(() => {
    server = createServer();
  });

  afterEach(() => {
    server?.close();
    server = undefined;
  });

  it("createServer는 net.Server를 반환한다", () => {
    expectTypeOf(createServer).returns.toEqualTypeOf<net.Server>();
  });

  it("요청을 보내면 HTTP/1.1 200 OK\r\n로 시작하는 응답이 온다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
  });

  it("헤더 끝이 오기 전엔 응답하지 않는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "GET / HTTP/1.1\r\nHost: loc",
      "alhost\r\n\r\n",
    ]);
    expect(snapshots[0]).toBe("");
    expect(response).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
  });

  it("헤더 끝의 빈 줄이 별도 조각으로 와도 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "GET / HTTP/1.1\r\nHost: loc",
      "alhost\r\n",
      "\r\n",
    ]);
    expect(snapshots[0]).toBe("");
    expect(response).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
  });

  it("없는 경로로 요청하면 404 Not Found로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /nope HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toMatch(/^HTTP\/1\.1 404 Not Found\r\n/);
  });

  it("없는 경로로 요청하면 404 응답 하나만 온다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /nope HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toBe("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
  });

  it.each(["/hi", "/abc", "/users/1", "/index.html"])(
    "%s로 요청하면 404로 응답한다",
    async (path) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
    },
  );

  it("/hello로 요청하면 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
  });

  it("/hello로 요청하면 본문 hello를 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("/hi-ko로 요청하면 한글 본문의 바이트 길이를 Content-Length로 보낸다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\n안녕");
  });

  it.each(["POST", "PUT", "DELETE"])(
    "/hello에 %s 메서드로 요청하면 405 Method Not Allowed로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `${method} /hello HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe(
        "HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\n\r\n",
      );
    },
  );

  it.each(["/hello?", "/hello?name=jisu", "/hello?x=1"])(
    "쿼리 문자열이 붙은 %s로 요청해도 경로에 맞는 본문을 응답한다",
    async (path) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it("HEAD로 요청하면 본문 없이 GET과 같은 헤더로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "HEAD /hello HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n");
  });

  it.each([
    "GARBAGE\r\n\r\n",
    "GET /hello\r\n\r\n",
    "GET /hello\r\nHost: localhost\r\n\r\n",
    "GET /hello HTTP/1.1 extra\r\nHost: localhost\r\n\r\n",
    "GET /hello FOO\r\nHost: localhost\r\n\r\n",
    "GET /hello http/1.1\r\nHost: localhost\r\n\r\n",
    "GET /hello HTTP/1\r\nHost: localhost\r\n\r\n",
  ])("요청줄 형식이 잘못된 %j 요청은 400 Bad Request로 응답한다", async (request) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, request);
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["HTTP/2.0", "HTTP/3.0"])(
    "지원하지 않는 HTTP 버전인 %s로 요청하면 505 HTTP Version Not Supported로 응답한다",
    async (version) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello ${version}\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 505 HTTP Version Not Supported\r\nConnection: close\r\n\r\n");
    },
  );

  it("HTTP/1.1 요청에 Host 헤더가 없으면 400 Bad Request로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /hello HTTP/1.1\r\n\r\n");
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it("HTTP/1.0 요청은 Host 헤더가 없어도 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /hello HTTP/1.0\r\n\r\n");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("Host 헤더가 첫 번째 헤더가 아니어도 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "GET /hello HTTP/1.1\r\nAccept: */*\r\nHost: localhost\r\n\r\n",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["host", "HOST", "hOsT"])("Host 헤더 이름이 %s여도 200으로 응답한다", async (name) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${name}: localhost\r\n\r\n`);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["X-Host: localhost", "User-Agent: Hostile", "Accept: host"])(
    "Host 헤더 없이 %j만 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${header}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "Host: localhost\r\nHost: localhost",
    "Host: a.com\r\nHost: b.com",
    "Host: localhost\r\nhost: localhost",
  ])("Host 헤더가 두 개인 %j 요청은 400 Bad Request로 응답한다", async (headers) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["Host: localhost\r\nAccept : */*", "Host: localhost\r\nUser-Agent\t: curl"])(
    "콜론 앞에 공백이 있는 헤더 %j가 있으면 400 Bad Request로 응답한다",
    async (headers) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["Host: localhost\r\nGarbage", "Host: localhost\r\nAccept */*"])(
    "콜론이 없는 헤더 줄 %j가 있으면 400 Bad Request로 응답한다",
    async (headers) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["Host:localhost", "Host:\tlocalhost", "Host:   localhost"])(
    "콜론 뒤 공백이 %j처럼 없거나 여러 개여도 200으로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${header}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["Host: localhost\r\n: x", "Host: localhost\r\nFoo Bar: x"])(
    "이름이 비었거나 공백이 섞인 헤더 %j가 있으면 400 Bad Request로 응답한다",
    async (headers) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "Host: localhost\r\nFoo\tBar: x",
    "Host: localhost\r\nFoo@Bar: x",
    "Host: localhost\r\nFoo(Bar): x",
  ])(
    "이름에 token이 아닌 문자가 있는 헤더 %j가 있으면 400 Bad Request로 응답한다",
    async (headers) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it("HTTP/1.1 요청에 Host 헤더가 없으면 없는 경로여도 400 Bad Request로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "GET /nope HTTP/1.1\r\n\r\n");
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["FOO", "get"])(
    "모르는 메서드 %s로 요청하면 501 Not Implemented로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `${method} /hello HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["G(T", "GE@T", "GET,"])(
    "메서드 %j가 token이 아니면 400 Bad Request로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `${method} /hello HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["GET hello", "HEAD hello", "POST hello", "FOO hello"])(
    "요청줄 %j처럼 요청 대상이 /로 시작하지 않으면 400 Bad Request로 응답한다",
    async (methodAndRequestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `${methodAndRequestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["http://localhost/hello", "http://localhost/hello?x=1"])(
    "요청 대상이 %s처럼 absolute-form이어도 경로에 맞는 본문을 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["http://localhost/hello/extra", "http://localhost/hi-ko/x", "http://localhost/users/1"])(
    "absolute-form 요청 대상 %s의 경로 전체를 보고 없는 경로면 404로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
    },
  );

  it.each(["http://localhost", "http://localhost?x=1"])(
    "absolute-form 요청 대상 %s처럼 경로가 비어 있으면 /로 보고 200으로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
    },
  );

  it.each(["http", "httpfoo/hello"])(
    "요청 대상 %j처럼 scheme://가 없으면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["httpfoo://localhost/hello", "httpx://localhost/hello"])(
    "요청 대상 %j처럼 scheme이 http/https가 아니면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["HTTP://localhost/hello", "Http://localhost/hello", "HTTPS://localhost/hello"])(
    "요청 대상 %s처럼 scheme이 대문자여도 경로에 맞는 본문을 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["http:///hello", "https:///hello", "http://"])(
    "absolute-form 요청 대상 %j처럼 authority가 비어 있으면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["http://localhost?next=/hello", "http://localhost?a=/hi-ko"])(
    "absolute-form 요청 대상 %s처럼 query에 /가 있어도 경로는 비어 있으므로 /로 보고 200으로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
    },
  );

  it.each([
    "http://localhost/hello#frag",
    "http://localhost#frag",
    "http://localhost/hello?x=1#frag",
  ])(
    "absolute-form 요청 대상 %s처럼 fragment가 있으면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["local host", "localhost/hello", "user@localhost", "localhost:abc"])(
    "Host 헤더 값이 %s처럼 잘못된 형식이면 400 Bad Request로 응답한다",
    async (host) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\nHost: ${host}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "http://user:pass@localhost/hello",
    "http://user@localhost/hello",
    "http://localhost:abc/hello",
    "http://local%zzhost/hello",
  ])(
    "absolute-form 요청 대상 %s처럼 authority가 잘못된 형식이면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["http://:80/hello", "http://:/hello", "http://:80"])(
    "absolute-form 요청 대상 %s처럼 host 없이 포트만 있으면 400 Bad Request로 응답한다",
    async (requestTarget) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET ${requestTarget} HTTP/1.1\r\nHost: localhost\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([":80", ":"])(
    "Host 헤더 값이 %j처럼 host 없이 포트만 있으면 400 Bad Request로 응답한다",
    async (host) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\nHost: ${host}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "GET /hello HTTP/1.1\r\nHost:\r\n\r\n",
    "GET /hello HTTP/1.1\r\nHost: \r\n\r\n",
    "GET http://localhost/hello HTTP/1.1\r\nHost:\r\n\r\n",
  ])("Host 헤더 값이 비어 있는 %j 요청은 200으로 응답한다", async (request) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, request);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("요청줄 앞에 빈 줄이 하나 있어도 무시하고 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, "\r\nGET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["X-Foo: a\x00b", "X-Foo: \x00"])(
    "헤더 값에 NUL 문자가 있는 %j 헤더가 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["X-Foo: a\rb", "X-Foo: a\rb\rc"])(
    "헤더 값에 bare CR이 있는 %j 헤더가 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["X-Foo: \rb", "Host: \rlocalhost"])(
    "헤더 값 맨 앞에 bare CR이 있는 %j 헤더가 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const headers = header.startsWith("Host") ? header : `Host: localhost\r\n${header}`;
      const response = await sendRaw(port, `GET /hello HTTP/1.1\r\n${headers}\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["X-Foo: a\nb", "X-Foo: a\nHost: evil", "X-Foo: \nb"])(
    "헤더 값에 bare LF가 있는 %j 헤더가 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["X-Foo: a\x01b", "X-Foo: a\x1fb", "X-Foo: a\x7fb"])(
    "헤더 값에 제어 문자가 있는 %j 헤더가 있으면 400 Bad Request로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["X-Foo: a\tb", "X-Foo: 안녕"])(
    "헤더 값에 %j처럼 허용된 문자만 있으면 200으로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each([
    "\r\n\r\nGET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
    "\r\n\r\n\r\nGET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
  ])("요청줄 앞에 빈 줄이 여러 개 있는 %j 요청도 무시하고 200으로 응답한다", async (request) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(port, request);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("요청줄 앞의 빈 줄들이 별도 조각으로 먼저 와도 기다렸다가 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "\r\n\r\n",
      "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(snapshots[0]).toBe("");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["/hel\x01lo", "/hello\x7f", "/hello?x=\x1f"])(
    "요청 대상에 제어 문자가 있는 %j 요청은 400 Bad Request로 응답한다",
    async (target) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `GET ${target} HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "Content-Length: abc",
    "Content-Length: -1",
    "Content-Length: 1.5",
    "Content-Length:",
    "Content-Length: 1, 2",
    "Content-Length: 1\r\nContent-Length: 2",
  ])("Content-Length가 잘못된 %j 요청은 400 Bad Request로 응답한다", async (header) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
    );
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it("Content-Length가 0이면 200으로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "GET /hello HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["GET", "HEAD"])(
    "%s 요청에 Content-Length가 잘못되었으면 400 Bad Request로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `${method} /hello HTTP/1.1\r\nHost: localhost\r\nContent-Length: abc\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it("Content-Length가 잘못되었으면 없는 경로여도 400 Bad Request로 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "GET /nope HTTP/1.1\r\nHost: localhost\r\nContent-Length: abc\r\n\r\n",
    );
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["POST", "PUT", "DELETE", "FOO"])(
    "%s 요청에 Content-Length가 잘못되었으면 메서드를 판단하기 전에 400 Bad Request로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `${method} /hello HTTP/1.1\r\nHost: localhost\r\nContent-Length: abc\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["GET", "HEAD"])("%s 요청에 본문이 있어도 무시하고 200으로 응답한다", async (method) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      `${method} /hello HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5\r\n\r\nhello`,
    );
    const expectedBody = method === "HEAD" ? "" : "hello";
    expect(response).toBe(`HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n${expectedBody}`);
  });

  it.each([
    "Transfer-Encoding: chunked\r\nContent-Length: 5",
    "Content-Length: 0\r\nTransfer-Encoding: chunked",
  ])(
    "Transfer-Encoding과 Content-Length가 함께 있는 %j 요청은 400 Bad Request로 응답한다",
    async (headers) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "Content-Length: 5\r\nContent-Length: 5",
    "Content-Length: 5, 5",
    "Content-Length: 0\r\nContent-Length: 0",
  ])("Content-Length 값이 모두 같은 %j 요청은 200으로 응답한다", async (headers) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const body = headers.includes("0\r\n") ? "" : "hello";
    const response = await sendRaw(
      port,
      `GET /hello HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n\r\n${body}`,
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each([
    "Content-Length: 5\r\nContent-Length: 3",
    "Content-Length: 5, 3",
    "Content-Length: 5,",
    "Content-Length: 5, abc",
  ])("Content-Length 값이 서로 다른 %j 요청은 400 Bad Request로 응답한다", async (headers) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      `GET /hello HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n\r\n`,
    );
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["chunked", "Chunked", "CHUNKED"])(
    "코딩 이름의 대소문자와 상관없이 Transfer-Encoding: %j 요청은 200으로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n` +
          "0\r\n\r\n",
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["Transfer-Encoding: foo, chunked", "Transfer-Encoding: gzip, chunked"])(
    "chunked가 마지막이지만 처리할 수 없는 전송 코딩이 있는 %j 요청은 501 Not Implemented로 응답한다",
    async (header) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\n${header}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["chunked, gzip", "gzip", "foo"])(
    "chunked가 마지막 전송 코딩이 아닌 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["Chunked, gzip", "CHUNKED, gzip"])(
    "코딩 이름의 대소문자와 상관없이 chunked가 마지막이 아니면 400 Bad Request로 응답한다: %j",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "Transfer-Encoding: chunked, chunked",
    "Transfer-Encoding: chunked\r\nTransfer-Encoding: chunked",
  ])("chunked가 두 번 이상 있는 %j 요청은 400 Bad Request로 응답한다", async (headers) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      `GET /hello HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n\r\n`,
    );
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each(["chunked", "foo"])(
    "HTTP/1.0 요청에 Transfer-Encoding: %s가 있으면 400 Bad Request로 응답한다",
    async (coding) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.0\r\nTransfer-Encoding: ${coding}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["chunked,", ", chunked", "chunked, ,", "chunked ,  ,"])(
    "Transfer-Encoding의 빈 리스트 요소와 공백만 있는 요소는 무시하므로 %j 요청은 200으로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n` +
          "0\r\n\r\n",
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["gzip,, chunked", "gzip, chunked ,"])(
    "Transfer-Encoding의 빈 리스트 요소는 무시하는 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["gzip, , chunked"])(
    "공백만 있는 빈 리스트 요소도 무시하는 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["", ",", " , "])(
    "전송 코딩이 하나도 없는 Transfer-Encoding: %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["foo bar, chunked", "gz@ip, chunked", '"gzip", chunked'])(
    "전송 코딩 이름이 token이 아닌 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["gzip;level=1, chunked", "gzip ; level=1, chunked", "gzip;a=1;b=2, chunked"])(
    "매개변수가 붙은 전송 코딩 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["foo bar;x=1, chunked", "gz@ip;x=1, chunked", ";x=1, chunked"])(
    "매개변수가 붙어도 전송 코딩 이름이 token이 아닌 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["gzip;level, chunked", "gzip;, chunked"])(
    "=가 없는 전송 코딩 매개변수 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["gzip;a=1;b, chunked", "gzip;a=1;, chunked"])(
    "두 번째 이후 전송 코딩 매개변수에 =가 없는 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "gzip;=1, chunked",
    "gzip;a b=1, chunked",
    "gzip;a@=1, chunked",
    "gzip;a=1;=2, chunked",
  ])(
    "전송 코딩 매개변수 이름이 token이 아닌 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "gzip;a = 1, chunked",
    "gzip;a =1, chunked",
    "gzip;a= 1, chunked",
    "gzip;a\t=\t1, chunked",
  ])(
    "전송 코딩 매개변수의 = 양옆에 공백이 있는 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    "gzip;a=, chunked",
    "gzip;a= , chunked",
    "gzip;a=x y, chunked",
    "gzip;a=@, chunked",
    "gzip;a=x=y, chunked",
    "gzip;a=1;b=, chunked",
  ])("전송 코딩 매개변수 값이 token이 아닌 %j 요청은 400 Bad Request로 응답한다", async (value) => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
    );
    expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  });

  it.each([
    'gzip;a="x", chunked',
    'gzip;a="", chunked',
    'gzip;a="x y", chunked',
    'gzip;a="\\"", chunked',
  ])(
    "전송 코딩 매개변수 값이 quoted-string인 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([
    'gzip;a="x, chunked',
    'gzip;a=x", chunked',
    'gzip;a="x"y, chunked',
    'gzip;a="\\", chunked',
    'gzip;a=", chunked',
  ])(
    "전송 코딩 매개변수 값이 잘못된 quoted-string인 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(['gzip;a="x,y", chunked', 'gzip;a="x;y", chunked', 'gzip;a="x, y";b=1, chunked'])(
    "전송 코딩 매개변수 quoted-string 값 안에 구분자가 있는 %j 요청은 501 Not Implemented로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["chunked;a=1, chunked", 'Chunked;A="x", chunked', "chunked ;a=1, gzip, chunked"])(
    "매개변수가 붙은 chunked까지 chunked가 두 번 이상 있는 %j 요청은 400 Bad Request로 응답한다",
    async (value) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        `GET /hello HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: ${value}\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );
});

describe("HTTP Server - 요청 본문 읽기", () => {
  let server: net.Server | undefined;

  beforeEach(() => {
    server = createServer();
  });

  afterEach(() => {
    server?.close();
    server = undefined;
  });

  it("Content-Length만큼 본문이 도착하기 전엔 응답하지 않는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5\r\n\r\nhel",
      "lo",
    ]);
    expect(snapshots[0]).toBe("");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("POST /echo는 받은 본문을 그대로 돌려준다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nContent-Length: 5\r\n\r\nhello",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["GET", "HEAD", "PUT", "DELETE"])(
    "/echo에 %s 메서드로 요청하면 405와 Allow: POST로 응답한다",
    async (method) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(port, `${method} /echo HTTP/1.1\r\nHost: localhost\r\n\r\n`);
      expect(response).toBe(
        "HTTP/1.1 405 Method Not Allowed\r\nAllow: POST\r\nContent-Length: 0\r\n\r\n",
      );
    },
  );

  it("Content-Length보다 많은 바이트가 와도 Content-Length만큼만 본문으로 본다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\nhello",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nhel");
  });

  it("본문의 바이트를 UTF-8로 해석하지 않고 그대로 돌려준다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const body = Buffer.from([0xff, 0x00, 0xfe]);
    const response = await sendRawBytes(
      port,
      Buffer.concat([
        Buffer.from("POST /echo HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\n"),
        body,
      ]),
    );
    expect(response).toEqual(
      Buffer.concat([Buffer.from("HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\n"), body]),
    );
  });

  it("chunked 본문을 디코딩해서 돌려준다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
        "5\r\nhello\r\n" +
        "0\r\n\r\n",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["zz", "5x", "-5", "0x5", ""])(
    "chunk 크기가 16진수가 아닌 %j 요청은 400 Bad Request로 응답한다",
    async (size) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          `${size}\r\nhello\r\n0\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["helloXX", "hello\n", "hellox\r\n"])(
    "chunk 데이터 뒤에 CRLF가 없는 %j 요청은 400 Bad Request로 응답한다",
    async (data) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          `5\r\n${data}0\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it("chunked 본문 뒤에 trailer가 있어도 본문을 디코딩해서 돌려준다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
        "5\r\nhello\r\n" +
        "0\r\n" +
        "X-Foo: bar\r\n" +
        "\r\n",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("trailer 끝의 빈 줄이 오기 전엔 응답하지 않는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
        "5\r\nhello\r\n" +
        "0\r\n" +
        "X-Foo: bar\r\n",
      "\r\n",
    ]);
    expect(snapshots[0]).toBe("");
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it.each(["no-colon", "bad name: value", ": empty-name", "X-Foo: a\x01b"])(
    "trailer 줄이 %j처럼 잘못된 형식이면 400 Bad Request로 응답한다",
    async (line) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          "5\r\nhello\r\n" +
          "0\r\n" +
          `${line}\r\n` +
          "\r\n",
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each(["5;foo=bar", "5;foo", '5;foo="b;a r"', "5 ; foo = bar", "5;a=1;b=2"])(
    "chunk 확장 %j은 무시하고 본문을 디코딩해서 돌려준다",
    async (sizeLine) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          `${sizeLine}\r\nhello\r\n` +
          "0;last\r\n\r\n",
      );
      expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    },
  );

  it.each(["5;", "5;=bar", "5;foo=", '5;foo="unterminated', "5;fo o=bar", "5;foo=b@r"])(
    "chunk 확장이 %j처럼 잘못된 형식이면 400 Bad Request로 응답한다",
    async (sizeLine) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          `${sizeLine}\r\nhello\r\n` +
          "0\r\n\r\n",
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it.each([" 5", "\t5", "5 ", "5\t"])(
    "chunk 크기 앞뒤에 공백이 있는 %j 요청은 400 Bad Request로 응답한다",
    async (size) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const response = await sendRaw(
        port,
        "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
          `${size}\r\nhello\r\n0\r\n\r\n`,
      );
      expect(response).toBe("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    },
  );

  it("chunk가 여러 개면 순서대로 이어 붙여서 돌려준다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "POST /echo HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n" +
        "3\r\nhel\r\n" +
        "2\r\nlo\r\n" +
        "0\r\n\r\n",
    );
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("응답한 뒤에도 연결을 닫지 않고 같은 연결의 다음 요청에 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { snapshots, response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
      "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(snapshots[0]).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
    expect(response).toBe(
      "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello" +
        "HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\n안녕",
    );
  });

  it("Connection: close 요청에는 응답한 뒤 연결을 닫는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
      "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
  });

  it("요청 두 개가 한 번에 도착해도 순서대로 둘 다 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const response = await sendRaw(
      port,
      "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n" +
        "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n",
    );
    expect(response).toBe(
      "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello" +
        "HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\n안녕",
    );
  });

  it("Connection 값이 대소문자가 달라도 close면 응답한 뒤 연결을 닫는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: localhost\r\nConnection: Close\r\n\r\n",
      "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
  });

  it("Connection 값이 쉼표 목록이어도 close가 있으면 응답한 뒤 연결을 닫는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive, close\r\n\r\n",
      "GET /hi-ko HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
  });

  it("HTTP/1.0 요청에는 응답한 뒤 연결을 닫는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.0\r\n\r\n",
      "GET /hi-ko HTTP/1.0\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
  });

  it("HTTP/1.0 요청에 Connection: keep-alive가 있으면 응답한 뒤에도 연결을 유지한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.0\r\nConnection: keep-alive\r\n\r\n",
      "GET /hi-ko HTTP/1.0\r\n\r\n",
    ]);
    expect(response).toBe(
      "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: keep-alive\r\n\r\nhello" +
        "HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\n안녕",
    );
  });

  it("HTTP/1.0 keep-alive 요청에는 응답에 Connection: keep-alive를 넣는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.0\r\nConnection: keep-alive\r\n\r\n",
    ]);
    expect(response).toBe(
      "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: keep-alive\r\n\r\nhello",
    );
  });

  it("Connection: close 요청에는 응답에 Connection: close를 넣는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
  });

  it("HTTP/1.0 요청에 keep-alive와 close가 같이 있으면 응답에 Connection: close만 넣는다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /hello HTTP/1.0\r\nConnection: keep-alive, close\r\n\r\n",
    ]);
    expect(response).toBe("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
  });

  it("404 응답 뒤에도 연결을 닫지 않고 같은 연결의 다음 요청에 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "GET /nope HTTP/1.1\r\nHost: localhost\r\n\r\n",
      "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(response).toBe(
      "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n" +
        "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello",
    );
  });

  it("405 응답 뒤에도 연결을 닫지 않고 같은 연결의 다음 요청에 응답한다", async () => {
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server?.address() as AddressInfo;
    const { response } = await sendChunks(port, [
      "DELETE /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
      "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
    ]);
    expect(response).toBe(
      "HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\n\r\n" +
        "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello",
    );
  });

  it.each([
    ["400", "GET /hello HTTP/1.1\r\n\r\n", "HTTP/1.1 400 Bad Request"], // Host 없음
    ["501", "FOO /hello HTTP/1.1\r\nHost: localhost\r\n\r\n", "HTTP/1.1 501 Not Implemented"],
    [
      "505",
      "GET /hello HTTP/2.0\r\nHost: localhost\r\n\r\n",
      "HTTP/1.1 505 HTTP Version Not Supported",
    ],
  ])(
    "%s 응답처럼 연결을 닫는 응답에는 Connection: close를 넣고 다음 요청에 응답하지 않는다",
    async (_, request, statusLine) => {
      await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
      const { port } = server?.address() as AddressInfo;
      const { response } = await sendChunks(port, [
        request,
        "GET /hello HTTP/1.1\r\nHost: localhost\r\n\r\n",
      ]);
      expect(response).toBe(`${statusLine}\r\nConnection: close\r\n\r\n`);
    },
  );
});
