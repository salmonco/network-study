import net from "node:net";

const bodies = {
  "/": "",
  "/hello": "hello",
  "/hi-ko": "안녕",
  "/echo": "",
};

type Path = keyof typeof bodies;

const isAllowedPath = (path: string): path is Path => {
  return Object.keys(bodies).includes(path);
};

const allowedMethods = ["GET", "HEAD", "POST", "PUT", "DELETE"] as const;

type Method = (typeof allowedMethods)[number];

const isAllowedMethod = (method: string): method is Method =>
  allowedMethods.includes(method as Method);

const allowedMethodPerPath: Record<Path, Method[]> = {
  "/": ["GET", "HEAD"],
  "/hello": ["GET", "HEAD"],
  "/hi-ko": ["GET", "HEAD"],
  "/echo": ["POST"],
};

const isAllowedMethodPerPath = (path: Path, method: Method) =>
  allowedMethodPerPath[path].includes(method);

const allowedHttpVersions = ["HTTP/1.0", "HTTP/1.1"] as const;

const isAllowedHttpVersion = (version: string): version is (typeof allowedHttpVersions)[number] => {
  return allowedHttpVersions.includes(version as (typeof allowedHttpVersions)[number]);
};

/**
 * @see https://www.rfc-editor.org/info/rfc9110/#section-5.6.2
 */
const tokenPattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const isToken = (s: string) => tokenPattern.test(s);

const isAbsoluteForm = (requestTarget: string) => {
  const upperCaseRequestTarget = requestTarget.toUpperCase();
  return (
    upperCaseRequestTarget.startsWith("HTTP://") || upperCaseRequestTarget.startsWith("HTTPS://")
  );
};

/**
 * authority는 "//" 뒤에서 시작해 처음 나오는 "/", "?", "#" 또는 끝에서 끝난다.
 * @see https://www.rfc-editor.org/rfc/rfc3986#section-3.2
 */
const splitAbsoluteForm = (absoluteForm: string) => {
  const afterScheme = absoluteForm.slice(absoluteForm.indexOf("://") + "://".length);
  const authorityEnd = afterScheme.search(/[/?#]/);
  if (authorityEnd === -1) {
    return { authority: afterScheme, rest: "" };
  }
  return {
    authority: afterScheme.slice(0, authorityEnd),
    rest: afterScheme.slice(authorityEnd),
  };
};

/**
 * 경로가 비어 있으면 "/"로 본다.
 * @see https://www.rfc-editor.org/rfc/rfc9112#section-3.2.1
 */
const toOriginForm = (rest: string) => (rest.startsWith("/") ? rest : "/" + rest);

/**
 * Host = uri-host [ ":" port ]
 * uri-host 중 reg-name 형태만 검사한다. (IP-literal은 미지원)
 * @see https://www.rfc-editor.org/rfc/rfc9110#section-7.2
 * @see https://www.rfc-editor.org/rfc/rfc3986#section-3.2.2
 */
const authorityPattern = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=]|%[0-9A-Fa-f]{2})*(?::\d*)?$/;

const hasAuthoritySyntax = (s: string) => authorityPattern.test(s);

/**
 * "host[:port]"을 첫 콜론에서 나눈다. 콜론이 없으면 port는 undefined다.
 */
const splitHostPort = (s: string) => {
  const colonIndex = s.indexOf(":");
  if (colonIndex === -1) {
    return { host: s, port: undefined };
  }
  return { host: s.slice(0, colonIndex), port: s.slice(colonIndex + 1) };
};

/**
 * http URI의 authority는 host가 비면 안 된다.
 * @see https://www.rfc-editor.org/rfc/rfc9110#section-4.2.1
 */
const isValidUriAuthority = (s: string) => hasAuthoritySyntax(s) && splitHostPort(s).host !== "";

/**
 * Host 필드는 값 전체가 비어도 된다. 이때 서버는 기본 이름으로 대상 URI의 authority를 채운다.
 * 값이 있으면 그대로 대상 URI의 authority가 되므로 URI authority 규칙을 따른다.
 * @see https://www.rfc-editor.org/rfc/rfc9112#section-3.2
 * @see https://www.rfc-editor.org/rfc/rfc9112#section-3.3
 */
const isValidHostFieldValue = (s: string) => s === "" || isValidUriAuthority(s);

type HeaderField = { name: string; value: string };

/**
 * 헤더 줄을 첫 콜론에서 이름과 값으로 나눈다. 콜론이 없으면 undefined를 돌려준다.
 * 이름은 대소문자를 구분하지 않으므로 대문자로 맞추고, 값 앞뒤 공백은 값에 포함하지 않는다.
 * @see https://www.rfc-editor.org/rfc/rfc9112#section-5
 */
const parseHeaderLine = (line: string): HeaderField | undefined => {
  const colonIndex = line.indexOf(":");
  if (colonIndex === -1) {
    return undefined;
  }
  return {
    name: line.slice(0, colonIndex).toUpperCase(),
    value: line
      .slice(colonIndex + 1)
      .replace(/^[ \t]+|[ \t]+$/g, "")
      .toUpperCase(),
  };
};

const controlCharPattern = /[\x00-\x08\x0a-\x1f\x7f]/;

/**
 * @see https://www.rfc-editor.org/rfc/rfc9110#section-5.6.4
 */
const quotedStringPattern =
  /^"(?:[\t \x21\x23-\x5b\x5d-\x7e\x80-\xff]|\\[\t \x21-\x7e\x80-\xff])*"$/;

const isQuotedString = (s: string) => quotedStringPattern.test(s);

const splitOutsideQuotes = (s: string, separator: string) => {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes && c === "\\") {
      current += c + (s[i + 1] ?? "");
      i++;
    } else if (c === '"') {
      inQuotes = !inQuotes;
      current += c;
    } else if (!inQuotes && c === separator) {
      parts.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  parts.push(current);
  return parts;
};

const isValidHeaderList = (headerList: (HeaderField | undefined)[]) =>
  headerList.every((v) => v !== undefined && isToken(v.name)) &&
  headerList.every((v) => !v?.value.includes("\r") && !v?.value.includes("\n")) &&
  headerList.every((v) => v !== undefined && !controlCharPattern.test(v.value));

const parseParameter = (part: string) =>
  splitOutsideQuotes(part, ";")
    .slice(1)
    .map((v) => v.trim() ?? "");

const parseParameters = (parts: string[]) =>
  parts.filter((v) => v.includes(";")).flatMap((v) => parseParameter(v));

const isValidParameters = (parameters: string[]) => {
  const names = parameters.map((v) => v.split("=")[0]?.trim() ?? "");
  const values = parameters.map((v) => v.slice(v.indexOf("=") + 1)?.trim() ?? "");
  return names.every((v) => isToken(v)) && values.every((v) => isToken(v) || isQuotedString(v));
};

const handleBuffer = (socket: net.Socket, buffer: Buffer): Buffer | undefined => {
  let offset = 0;
  while (buffer[offset] === 0x0d && buffer[offset + 1] === 0x0a) {
    offset += 2;
  }
  const headerEnd = buffer.indexOf("\r\n\r\n", offset);
  if (headerEnd === -1) {
    return;
  }
  const requestHeader = buffer.subarray(offset, headerEnd).toString();
  const [requestLine, ...additionalRequestArr] = requestHeader.split("\r\n");
  const tokens = (requestLine ?? "").split(" ");
  if (tokens.length !== 3) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.end();
    return;
  }
  const [method, requestTarget, httpVersion] = tokens;
  const headerList = additionalRequestArr.map(parseHeaderLine);
  const hostFieldValues = headerList.flatMap((v) => (v?.name === "HOST" ? [v.value] : []));
  if (httpVersion !== "HTTP/1.0" && hostFieldValues.length !== 1) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.end();
    return;
  }
  const [hostFieldValue] = hostFieldValues;
  if (hostFieldValue !== undefined && !isValidHostFieldValue(hostFieldValue)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.end();
    return;
  }
  if (!isValidHeaderList(headerList)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.end();
    return;
  }
  const contentLengthFieldValues = headerList.flatMap((v) =>
    v?.name === "CONTENT-LENGTH" ? [v.value] : [],
  );
  const contentLengthParts = contentLengthFieldValues.flatMap((v) =>
    v.split(",").map((p) => p.trim()),
  );
  const transferEncodingFieldValues = headerList.flatMap((v) =>
    v?.name === "TRANSFER-ENCODING" ? [v.value] : [],
  );
  const transferEncodingParts = transferEncodingFieldValues.flatMap((v) =>
    splitOutsideQuotes(v, ",")
      .filter((n) => n.trim() !== "")
      .map((p) => p.trim().toUpperCase()),
  );
  const transferEncodingPartsWithoutParameter = transferEncodingParts.map(
    (v) => splitOutsideQuotes(v, ";")[0]?.trim() ?? "",
  );
  const transferEncodingPartsParameters = parseParameters(transferEncodingParts);

  if (
    (contentLengthFieldValues.length > 0 && transferEncodingFieldValues.length > 0) ||
    new Set(contentLengthParts).size > 1 ||
    contentLengthParts.some((v) => !/^\d+$/.test(v)) ||
    (transferEncodingFieldValues.length > 0 &&
      (transferEncodingParts.at(-1) !== "CHUNKED" || httpVersion === "HTTP/1.0")) ||
    transferEncodingPartsWithoutParameter.filter((v) => v === "CHUNKED").length > 1 ||
    transferEncodingPartsWithoutParameter.some((v) => !isToken(v)) ||
    !isValidParameters(transferEncodingPartsParameters) ||
    transferEncodingPartsParameters.some((v) => !v.includes("="))
  ) {
    socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
    socket.end();
    return;
  }
  const isChunkedOnly =
    transferEncodingPartsWithoutParameter.length === 1 &&
    transferEncodingPartsWithoutParameter[0] === "CHUNKED";
  if (transferEncodingFieldValues.length > 0 && !isChunkedOnly) {
    socket.write(`HTTP/1.1 501 Not Implemented\r\n\r\n`);
    socket.end();
    return;
  }
  if (httpVersion === undefined || !/^HTTP\/\d\.\d$/.test(httpVersion)) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.end();
    return;
  }
  if (!isAllowedHttpVersion(httpVersion)) {
    socket.write("HTTP/1.1 505 HTTP Version Not Supported\r\n\r\n");
    socket.end();
    return;
  }
  let parsedRequestTarget = requestTarget;
  if (requestTarget !== undefined && isAbsoluteForm(requestTarget)) {
    const { authority, rest } = splitAbsoluteForm(requestTarget);
    if (!isValidUriAuthority(authority)) {
      socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
      socket.end();
      return;
    }
    parsedRequestTarget = toOriginForm(rest);
  }
  if (
    parsedRequestTarget !== undefined &&
    (parsedRequestTarget.includes("#") || controlCharPattern.test(parsedRequestTarget))
  ) {
    socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
    socket.end();
    return;
  }
  const path = parsedRequestTarget?.split("?")[0];
  if (!path?.startsWith("/")) {
    socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
    socket.end();
    return;
  }
  if (method === undefined || !isToken(method)) {
    socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
    socket.end();
    return;
  }
  if (!isAllowedMethod(method)) {
    socket.write(`HTTP/1.1 501 Not Implemented\r\n\r\n`);
    socket.end();
    return;
  }
  if (isAllowedPath(path) && !isAllowedMethodPerPath(path, method)) {
    socket.write(
      `HTTP/1.1 405 Method Not Allowed\r\nAllow: ${allowedMethodPerPath[path].join(", ")}\r\n\r\n`,
    );
    socket.end();
    return;
  }
  const requestBody = buffer.subarray(headerEnd + 4);
  const contentLength = Number(contentLengthParts[0] ?? 0);
  if (requestBody.length < contentLength) {
    return;
  }
  let requestBodyBuffer: Buffer;
  let requestEnd: number = 0;
  if (isChunkedOnly) {
    const parts: Buffer[] = [];
    let pos = headerEnd + 4;
    while (true) {
      const lineEnd = buffer.indexOf("\r\n", pos);
      if (lineEnd === -1) {
        return;
      }
      const sizeLine = buffer.subarray(pos, lineEnd).toString();
      const parameters = parseParameter(sizeLine);
      if (!isValidParameters(parameters)) {
        socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
        socket.end();
        return;
      }
      const sizeWithoutParameter = sizeLine.split(";")[0] ?? "";
      const sizeWithoutParameterTrimRear =
        parameters.length > 0 ? sizeWithoutParameter.replace(/[ \t]+$/, "") : sizeWithoutParameter;
      if (!/^[0-9A-Fa-f]+$/.test(sizeWithoutParameterTrimRear)) {
        socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
        socket.end();
        return;
      }
      const size = parseInt(sizeLine, 16);
      const dataStart = lineEnd + 2;
      const dataEnd = dataStart + size;
      if (buffer.length < dataEnd + 2) {
        return;
      }
      if (size !== 0 && (buffer[dataEnd] !== 0x0d || buffer[dataEnd + 1] !== 0x0a)) {
        socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
        socket.end();
        return;
      }
      parts.push(buffer.subarray(dataStart, dataEnd));
      if (size === 0) {
        const trailer = buffer.subarray(dataStart);
        if (trailer[0] === 0x0d && trailer[1] === 0x0a) {
          requestEnd = dataStart + 2;
          break;
        }
        if (trailer.includes("\r\n\r\n")) {
          const trailerHeaderList = trailer
            .subarray(0, trailer.indexOf("\r\n\r\n"))
            .toString()
            .split("\r\n")
            .map((v) => parseHeaderLine(v));
          if (!isValidHeaderList(trailerHeaderList)) {
            socket.write(`HTTP/1.1 400 Bad Request\r\n\r\n`);
            socket.end();
            return;
          }
          requestEnd = dataStart + trailer.indexOf("\r\n\r\n") + 4;
          break;
        }
        return;
      }
      pos = dataEnd + 2;
    }
    requestBodyBuffer = Buffer.concat(parts);
  } else {
    requestBodyBuffer = requestBody.subarray(0, contentLength);
    requestEnd = headerEnd + 4 + contentLength;
  }
  let responseStatusLine = "HTTP/1.1 200 OK\r\n";
  let responseBody: string | Buffer;
  if (!isAllowedPath(path)) {
    responseStatusLine = "HTTP/1.1 404 Not Found\r\n";
    responseBody = "";
  } else if (path === "/echo") {
    responseBody = requestBodyBuffer;
  } else {
    responseBody = bodies[path];
  }
  socket.write(responseStatusLine);
  const connectionFieldValues = headerList.flatMap((v) =>
    v?.name === "CONNECTION" ? [v.value] : [],
  );
  const connectionParts = connectionFieldValues.flatMap((v) => v.split(",").map((p) => p.trim()));
  socket.write(`Content-Length: ${Buffer.byteLength(responseBody)}\r\n`);
  if (connectionParts.includes("CLOSE")) {
    socket.write(`Connection: close\r\n`);
  } else if (httpVersion === "HTTP/1.0" && connectionParts.includes("KEEP-ALIVE")) {
    socket.write(`Connection: keep-alive\r\n`);
  }
  socket.write("\r\n");
  if (method !== "HEAD") {
    socket.write(responseBody);
  }
  if (connectionParts.includes("CLOSE")) {
    socket.end();
    return;
  }
  if (httpVersion === "HTTP/1.0" && !connectionParts.includes("KEEP-ALIVE")) {
    socket.end();
    return;
  }
  return buffer.subarray(requestEnd);
};

export const createServer = () => {
  return net.createServer((socket) => {
    let chunks: Buffer[] = [];
    socket.on("data", (chunk) => {
      chunks.push(chunk);
      while (true) {
        const rest = handleBuffer(socket, Buffer.concat(chunks));
        if (rest === undefined) {
          break;
        }
        chunks = [rest];
        if (rest.length === 0) {
          break;
        }
      }
    });
  });
};
