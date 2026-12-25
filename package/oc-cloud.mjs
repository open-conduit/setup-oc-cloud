#!/usr/bin/env node

// src/bin/oc-cloud.ts
import { spawn } from "node:child_process";
import { appendFile, mkdir as mkdir2, readFile as readFile2, writeFile as writeFile2 } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { createInterface } from "node:readline/promises";

// ../lib-cloud-client/src/client.ts
import { randomUUID } from "node:crypto";

// ../../node_modules/.pnpm/openapi-fetch@0.17.0/node_modules/openapi-fetch/dist/index.mjs
var PATH_PARAM_RE = /\{[^{}]+\}/g;
var supportsRequestInitExt = () => {
  return typeof process === "object" && Number.parseInt(process?.versions?.node?.substring(0, 2)) >= 18 && process.versions.undici;
};
function randomID() {
  return Math.random().toString(36).slice(2, 11);
}
function createClient(clientOptions) {
  let {
    baseUrl = "",
    Request: CustomRequest = globalThis.Request,
    fetch: baseFetch = globalThis.fetch,
    querySerializer: globalQuerySerializer,
    bodySerializer: globalBodySerializer,
    pathSerializer: globalPathSerializer,
    headers: baseHeaders,
    requestInitExt = void 0,
    ...baseOptions
  } = { ...clientOptions };
  requestInitExt = supportsRequestInitExt() ? requestInitExt : void 0;
  baseUrl = removeTrailingSlash(baseUrl);
  const globalMiddlewares = [];
  async function coreFetch(schemaPath, fetchOptions) {
    const {
      baseUrl: localBaseUrl,
      fetch: fetch2 = baseFetch,
      Request: Request2 = CustomRequest,
      headers,
      params = {},
      parseAs = "json",
      querySerializer: requestQuerySerializer,
      bodySerializer = globalBodySerializer ?? defaultBodySerializer,
      pathSerializer: requestPathSerializer,
      body,
      middleware: requestMiddlewares = [],
      ...init
    } = fetchOptions || {};
    let finalBaseUrl = baseUrl;
    if (localBaseUrl) {
      finalBaseUrl = removeTrailingSlash(localBaseUrl) ?? baseUrl;
    }
    let querySerializer = typeof globalQuerySerializer === "function" ? globalQuerySerializer : createQuerySerializer(globalQuerySerializer);
    if (requestQuerySerializer) {
      querySerializer = typeof requestQuerySerializer === "function" ? requestQuerySerializer : createQuerySerializer({
        ...typeof globalQuerySerializer === "object" ? globalQuerySerializer : {},
        ...requestQuerySerializer
      });
    }
    const pathSerializer = requestPathSerializer || globalPathSerializer || defaultPathSerializer;
    const serializedBody = body === void 0 ? void 0 : bodySerializer(
      body,
      // Note: we declare mergeHeaders() both here and below because it’s a bit of a chicken-or-egg situation:
      // bodySerializer() needs all headers so we aren’t dropping ones set by the user, however,
      // the result of this ALSO sets the lowest-priority content-type header. So we re-merge below,
      // setting the content-type at the very beginning to be overwritten.
      // Lastly, based on the way headers work, it’s not a simple “present-or-not” check becauase null intentionally un-sets headers.
      mergeHeaders(baseHeaders, headers, params.header)
    );
    const finalHeaders = mergeHeaders(
      // with no body, we should not to set Content-Type
      serializedBody === void 0 || // if serialized body is FormData; browser will correctly set Content-Type & boundary expression
      serializedBody instanceof FormData ? {} : {
        "Content-Type": "application/json"
      },
      baseHeaders,
      headers,
      params.header
    );
    const finalMiddlewares = [...globalMiddlewares, ...requestMiddlewares];
    const requestInit = {
      redirect: "follow",
      ...baseOptions,
      ...init,
      body: serializedBody,
      headers: finalHeaders
    };
    let id;
    let options2;
    let request2 = new Request2(
      createFinalURL(schemaPath, { baseUrl: finalBaseUrl, params, querySerializer, pathSerializer }),
      requestInit
    );
    let response;
    for (const key in init) {
      if (!(key in request2)) {
        request2[key] = init[key];
      }
    }
    if (finalMiddlewares.length) {
      id = randomID();
      options2 = Object.freeze({
        baseUrl: finalBaseUrl,
        fetch: fetch2,
        parseAs,
        querySerializer,
        bodySerializer,
        pathSerializer
      });
      for (const m of finalMiddlewares) {
        if (m && typeof m === "object" && typeof m.onRequest === "function") {
          const result = await m.onRequest({
            request: request2,
            schemaPath,
            params,
            options: options2,
            id
          });
          if (result) {
            if (result instanceof Request2) {
              request2 = result;
            } else if (result instanceof Response) {
              response = result;
              break;
            } else {
              throw new Error("onRequest: must return new Request() or Response() when modifying the request");
            }
          }
        }
      }
    }
    if (!response) {
      try {
        response = await fetch2(request2, requestInitExt);
      } catch (error2) {
        let errorAfterMiddleware = error2;
        if (finalMiddlewares.length) {
          for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
            const m = finalMiddlewares[i];
            if (m && typeof m === "object" && typeof m.onError === "function") {
              const result = await m.onError({
                request: request2,
                error: errorAfterMiddleware,
                schemaPath,
                params,
                options: options2,
                id
              });
              if (result) {
                if (result instanceof Response) {
                  errorAfterMiddleware = void 0;
                  response = result;
                  break;
                }
                if (result instanceof Error) {
                  errorAfterMiddleware = result;
                  continue;
                }
                throw new Error("onError: must return new Response() or instance of Error");
              }
            }
          }
        }
        if (errorAfterMiddleware) {
          throw errorAfterMiddleware;
        }
      }
      if (finalMiddlewares.length) {
        for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
          const m = finalMiddlewares[i];
          if (m && typeof m === "object" && typeof m.onResponse === "function") {
            const result = await m.onResponse({
              request: request2,
              response,
              schemaPath,
              params,
              options: options2,
              id
            });
            if (result) {
              if (!(result instanceof Response)) {
                throw new Error("onResponse: must return new Response() when modifying the response");
              }
              response = result;
            }
          }
        }
      }
    }
    const contentLength = response.headers.get("Content-Length");
    if (response.status === 204 || request2.method === "HEAD" || contentLength === "0" && !response.headers.get("Transfer-Encoding")?.includes("chunked")) {
      return response.ok ? { data: void 0, response } : { error: void 0, response };
    }
    if (response.ok) {
      const getResponseData = async () => {
        if (parseAs === "stream") {
          return response.body;
        }
        if (parseAs === "json" && !contentLength) {
          const raw = await response.text();
          return raw ? JSON.parse(raw) : void 0;
        }
        return await response[parseAs]();
      };
      return { data: await getResponseData(), response };
    }
    let error = await response.text();
    try {
      error = JSON.parse(error);
    } catch {
    }
    return { error, response };
  }
  return {
    request(method, url, init) {
      return coreFetch(url, { ...init, method: method.toUpperCase() });
    },
    /** Call a GET endpoint */
    GET(url, init) {
      return coreFetch(url, { ...init, method: "GET" });
    },
    /** Call a PUT endpoint */
    PUT(url, init) {
      return coreFetch(url, { ...init, method: "PUT" });
    },
    /** Call a POST endpoint */
    POST(url, init) {
      return coreFetch(url, { ...init, method: "POST" });
    },
    /** Call a DELETE endpoint */
    DELETE(url, init) {
      return coreFetch(url, { ...init, method: "DELETE" });
    },
    /** Call a OPTIONS endpoint */
    OPTIONS(url, init) {
      return coreFetch(url, { ...init, method: "OPTIONS" });
    },
    /** Call a HEAD endpoint */
    HEAD(url, init) {
      return coreFetch(url, { ...init, method: "HEAD" });
    },
    /** Call a PATCH endpoint */
    PATCH(url, init) {
      return coreFetch(url, { ...init, method: "PATCH" });
    },
    /** Call a TRACE endpoint */
    TRACE(url, init) {
      return coreFetch(url, { ...init, method: "TRACE" });
    },
    /** Register middleware */
    use(...middleware) {
      for (const m of middleware) {
        if (!m) {
          continue;
        }
        if (typeof m !== "object" || !("onRequest" in m || "onResponse" in m || "onError" in m)) {
          throw new Error("Middleware must be an object with one of `onRequest()`, `onResponse() or `onError()`");
        }
        globalMiddlewares.push(m);
      }
    },
    /** Unregister middleware */
    eject(...middleware) {
      for (const m of middleware) {
        const i = globalMiddlewares.indexOf(m);
        if (i !== -1) {
          globalMiddlewares.splice(i, 1);
        }
      }
    }
  };
}
function serializePrimitiveParam(name, value, options2) {
  if (value === void 0 || value === null) {
    return "";
  }
  if (typeof value === "object") {
    throw new Error(
      "Deeply-nested arrays/objects aren\u2019t supported. Provide your own `querySerializer()` to handle these."
    );
  }
  return `${name}=${options2?.allowReserved === true ? value : encodeURIComponent(value)}`;
}
function serializeObjectParam(name, value, options2) {
  if (!value || typeof value !== "object") {
    return "";
  }
  const values = [];
  const joiner = {
    simple: ",",
    label: ".",
    matrix: ";"
  }[options2.style] || "&";
  if (options2.style !== "deepObject" && options2.explode === false) {
    for (const k in value) {
      values.push(k, options2.allowReserved === true ? value[k] : encodeURIComponent(value[k]));
    }
    const final2 = values.join(",");
    switch (options2.style) {
      case "form": {
        return `${name}=${final2}`;
      }
      case "label": {
        return `.${final2}`;
      }
      case "matrix": {
        return `;${name}=${final2}`;
      }
      default: {
        return final2;
      }
    }
  }
  for (const k in value) {
    const finalName = options2.style === "deepObject" ? `${name}[${k}]` : k;
    values.push(serializePrimitiveParam(finalName, value[k], options2));
  }
  const final = values.join(joiner);
  return options2.style === "label" || options2.style === "matrix" ? `${joiner}${final}` : final;
}
function serializeArrayParam(name, value, options2) {
  if (!Array.isArray(value)) {
    return "";
  }
  if (options2.explode === false) {
    const joiner2 = { form: ",", spaceDelimited: "%20", pipeDelimited: "|" }[options2.style] || ",";
    const final = (options2.allowReserved === true ? value : value.map((v) => encodeURIComponent(v))).join(joiner2);
    switch (options2.style) {
      case "simple": {
        return final;
      }
      case "label": {
        return `.${final}`;
      }
      case "matrix": {
        return `;${name}=${final}`;
      }
      // case "spaceDelimited":
      // case "pipeDelimited":
      default: {
        return `${name}=${final}`;
      }
    }
  }
  const joiner = { simple: ",", label: ".", matrix: ";" }[options2.style] || "&";
  const values = [];
  for (const v of value) {
    if (options2.style === "simple" || options2.style === "label") {
      values.push(options2.allowReserved === true ? v : encodeURIComponent(v));
    } else {
      values.push(serializePrimitiveParam(name, v, options2));
    }
  }
  return options2.style === "label" || options2.style === "matrix" ? `${joiner}${values.join(joiner)}` : values.join(joiner);
}
function createQuerySerializer(options2) {
  return function querySerializer(queryParams) {
    const search = [];
    if (queryParams && typeof queryParams === "object") {
      for (const name in queryParams) {
        const value = queryParams[name];
        if (value === void 0 || value === null) {
          continue;
        }
        if (Array.isArray(value)) {
          if (value.length === 0) {
            continue;
          }
          search.push(
            serializeArrayParam(name, value, {
              style: "form",
              explode: true,
              ...options2?.array,
              allowReserved: options2?.allowReserved || false
            })
          );
          continue;
        }
        if (typeof value === "object") {
          search.push(
            serializeObjectParam(name, value, {
              style: "deepObject",
              explode: true,
              ...options2?.object,
              allowReserved: options2?.allowReserved || false
            })
          );
          continue;
        }
        search.push(serializePrimitiveParam(name, value, options2));
      }
    }
    return search.join("&");
  };
}
function defaultPathSerializer(pathname, pathParams) {
  let nextURL = pathname;
  for (const match of pathname.match(PATH_PARAM_RE) ?? []) {
    let name = match.substring(1, match.length - 1);
    let explode = false;
    let style = "simple";
    if (name.endsWith("*")) {
      explode = true;
      name = name.substring(0, name.length - 1);
    }
    if (name.startsWith(".")) {
      style = "label";
      name = name.substring(1);
    } else if (name.startsWith(";")) {
      style = "matrix";
      name = name.substring(1);
    }
    if (!pathParams || pathParams[name] === void 0 || pathParams[name] === null) {
      continue;
    }
    const value = pathParams[name];
    if (Array.isArray(value)) {
      nextURL = nextURL.replace(match, serializeArrayParam(name, value, { style, explode }));
      continue;
    }
    if (typeof value === "object") {
      nextURL = nextURL.replace(match, serializeObjectParam(name, value, { style, explode }));
      continue;
    }
    if (style === "matrix") {
      nextURL = nextURL.replace(match, `;${serializePrimitiveParam(name, value)}`);
      continue;
    }
    nextURL = nextURL.replace(match, style === "label" ? `.${encodeURIComponent(value)}` : encodeURIComponent(value));
  }
  return nextURL;
}
function defaultBodySerializer(body, headers) {
  if (body instanceof FormData) {
    return body;
  }
  if (headers) {
    const contentType = headers.get instanceof Function ? headers.get("Content-Type") ?? headers.get("content-type") : headers["Content-Type"] ?? headers["content-type"];
    if (contentType === "application/x-www-form-urlencoded") {
      return new URLSearchParams(body).toString();
    }
  }
  return JSON.stringify(body);
}
function createFinalURL(pathname, options2) {
  let finalURL = `${options2.baseUrl}${pathname}`;
  if (options2.params?.path) {
    finalURL = options2.pathSerializer(finalURL, options2.params.path);
  }
  let search = options2.querySerializer(options2.params.query ?? {});
  if (search.startsWith("?")) {
    search = search.substring(1);
  }
  if (search) {
    finalURL += `?${search}`;
  }
  return finalURL;
}
function mergeHeaders(...allHeaders) {
  const finalHeaders = new Headers();
  for (const h of allHeaders) {
    if (!h || typeof h !== "object") {
      continue;
    }
    const iterator = h instanceof Headers ? h.entries() : Object.entries(h);
    for (const [k, v] of iterator) {
      if (v === null) {
        finalHeaders.delete(k);
      } else if (Array.isArray(v)) {
        for (const v2 of v) {
          finalHeaders.append(k, v2);
        }
      } else if (v !== void 0) {
        finalHeaders.set(k, v);
      }
    }
  }
  return finalHeaders;
}
function removeTrailingSlash(url) {
  if (url.endsWith("/")) {
    return url.substring(0, url.length - 1);
  }
  return url;
}

// ../lib-cloud-client/src/client.ts
var CloudApiError = class extends Error {
  name = "CloudApiError";
  status;
  code;
  requestId;
  /** Seconds to wait before trying again, when the API said. */
  retryAfter;
  constructor(status, body, headers) {
    const b = body;
    const code2 = typeof b?.error === "string" ? b.error : "unexpected_response";
    const message = typeof b?.message === "string" ? b.message : "";
    super(`${status} ${code2}${message === "" ? "" : `: ${message}`}`);
    this.status = status;
    this.code = code2;
    this.requestId = headers.get("x-request-id") ?? void 0;
    const retry = headers.get("retry-after");
    this.retryAfter = retry === null ? void 0 : Number(retry);
  }
};
var unwrap = async (call) => {
  const { data, error, response } = await call;
  if (response.ok) return data;
  throw new CloudApiError(response.status, error, response.headers);
};
var createCloudClient = ({
  baseUrl,
  token,
  fetch: fetch2,
  userAgent = "oc-cloud-client"
}) => {
  const api = createClient({
    baseUrl,
    ...fetch2 === void 0 ? {} : { fetch: fetch2 }
  });
  api.use({
    onRequest: async ({ request: request2 }) => {
      const bearer = typeof token === "string" ? token : await token();
      request2.headers.set("authorization", `Bearer ${bearer}`);
      request2.headers.set("user-agent", userAgent);
      return request2;
    }
  });
  const ws = (workspaceId) => ({ path: { workspaceId } });
  return {
    api,
    workspaces: {
      list: () => unwrap(api.GET("/v1/workspaces")),
      get: (workspaceId) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}", { params: ws(workspaceId) })
      ),
      /**
       * Makes a workspace. Give the same `idempotencyKey` to every retry of
       * one create, so a lost answer never makes two.
       */
      create: (body, { idempotencyKey = randomUUID() } = {}) => unwrap(
        api.POST("/v1/workspaces", {
          params: { header: { "idempotency-key": idempotencyKey } },
          body
        })
      ),
      update: (workspaceId, body) => unwrap(
        api.PATCH("/v1/workspaces/{workspaceId}", {
          params: ws(workspaceId),
          body
        })
      ),
      delete: (workspaceId) => unwrap(
        api.DELETE("/v1/workspaces/{workspaceId}", {
          params: ws(workspaceId)
        })
      )
    },
    config: {
      get: (workspaceId) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/config", {
          params: ws(workspaceId)
        })
      ),
      validate: (workspaceId, config) => unwrap(
        api.POST("/v1/workspaces/{workspaceId}/config/validate", {
          params: ws(workspaceId),
          body: { config }
        })
      ),
      /**
       * Applies a config. With `generation` (from `get`), only over that
       * generation: a `generation_conflict` (412) means read and retry.
       */
      apply: (workspaceId, config, { generation } = {}) => unwrap(
        api.PUT("/v1/workspaces/{workspaceId}/config", {
          params: {
            ...ws(workspaceId),
            header: generation === void 0 ? {} : { "if-match": `"${generation}"` }
          },
          body: { config }
        })
      )
    },
    /** What agents finished in a month (`YYYY-MM`, UTC): this one without it. */
    results: (workspaceId, month) => unwrap(
      api.GET("/v1/workspaces/{workspaceId}/results", {
        params: {
          ...ws(workspaceId),
          query: month === void 0 ? {} : { month }
        }
      })
    ),
    work: {
      create: (workspaceId, body, { idempotencyKey = randomUUID() } = {}) => unwrap(
        api.POST("/v1/workspaces/{workspaceId}/work", {
          params: {
            ...ws(workspaceId),
            header: { "idempotency-key": idempotencyKey }
          },
          body
        })
      ),
      get: (workspaceId, workId) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/work/{workId}", {
          params: { path: { workspaceId, workId } }
        })
      ),
      list: (workspaceId, query = {}) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/work", {
          params: { ...ws(workspaceId), query }
        })
      ),
      runs: (workspaceId, workId) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/work/{workId}/runs", {
          params: { path: { workspaceId, workId } }
        })
      ),
      /**
       * A file a run kept (its id is in `runs(…).runs[].artifacts`), as
       * bytes. The API always sends `application/octet-stream`; the media
       * type the run gave it is the artifact's `mediaType` in `runs`.
       */
      artifact: async (workspaceId, artifactId) => {
        const { data, error, response } = await api.GET(
          "/v1/workspaces/{workspaceId}/artifacts/{artifactId}/content",
          {
            params: { path: { workspaceId, artifactId } },
            parseAs: "arrayBuffer"
          }
        );
        if (!response.ok || data === void 0) {
          throw new CloudApiError(response.status, error, response.headers);
        }
        return { bytes: new Uint8Array(data) };
      },
      cancel: (workspaceId, workId, reason) => unwrap(
        api.POST("/v1/workspaces/{workspaceId}/work/{workId}/cancel", {
          params: { path: { workspaceId, workId } },
          body: reason === void 0 ? {} : { reason }
        })
      )
    },
    events: {
      /** The workspace's Events, a page at a time, optionally of one type. */
      list: (workspaceId, query = {}) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/events", {
          params: { ...ws(workspaceId), query }
        })
      )
    },
    credentials: {
      /** Revokes this client's own credential: it may end no other. */
      revoke: (credentialId) => unwrap(
        api.POST("/v1/api-credentials/{credentialId}/revoke", {
          params: { path: { credentialId } }
        })
      )
    },
    secrets: {
      list: (workspaceId) => unwrap(
        api.GET("/v1/workspaces/{workspaceId}/secrets", {
          params: ws(workspaceId)
        })
      ),
      /** Write-only: the value is never returned. */
      put: (workspaceId, name, value) => unwrap(
        api.PUT("/v1/workspaces/{workspaceId}/secrets/{name}", {
          params: { path: { workspaceId, name } },
          body: { value }
        })
      ),
      delete: async (workspaceId, name) => {
        await unwrap(
          api.DELETE("/v1/workspaces/{workspaceId}/secrets/{name}", {
            params: { path: { workspaceId, name } }
          })
        );
      }
    }
  };
};
var exchangeOidcToken = ({
  baseUrl,
  trustId,
  token,
  fetch: fetch2,
  userAgent = "oc-cloud-client"
}) => {
  const api = createClient({
    baseUrl,
    headers: { "user-agent": userAgent },
    ...fetch2 === void 0 ? {} : { fetch: fetch2 }
  });
  return unwrap(
    api.POST("/v1/oidc-trusts/{trustId}/exchange", {
      params: { path: { trustId } },
      body: { token }
    })
  );
};
var trustAudience = (trustId) => `openconduit:trust:${trustId}`;
var retryable = (err) => err.status === 503 || err.status === 429 || err.status === 502;

// src/cli.ts
import { createHash as createHash2 } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";

// src/exit.ts
var exitCodes = {
  /** Done: the Work completed, or the call did what it was asked. */
  ok: 0,
  /** The Work failed. */
  workFailed: 1,
  /** The Work was cancelled (by a person, a policy or `--cancel-on-timeout`). */
  workCancelled: 2,
  /** Still not finished when `--timeout` ran out. */
  timedOut: 3,
  /** The agent handed the Work back (it needs a person), without `--accept-handoff`. */
  handedBack: 4,
  /** The config isn't valid. */
  configInvalid: 5,
  /** Someone else changed the config first, or an idempotency key was reused for another request. */
  conflict: 6,
  /** The workspace failed, or was still starting or asleep when the time ran out. */
  workspaceUnavailable: 7,
  /** The credential was refused: missing, expired, revoked or without the role. */
  unauthorized: 8,
  /** No such workspace, Work or artifact for this credential. */
  notFound: 9,
  /** Anything else the API refused, or couldn't be reached. */
  apiError: 10,
  /** The command line was wrong. */
  usage: 64
};
var Failure = class extends Error {
  name = "Failure";
  code;
  constructor(code2, message) {
    super(message);
    this.code = code2;
  }
};
var exitFor = (err) => {
  if (err instanceof Failure) return err.code;
  if (!(err instanceof CloudApiError)) return exitCodes.apiError;
  if (err.status === 401 || err.status === 403) return exitCodes.unauthorized;
  if (err.status === 404) return exitCodes.notFound;
  if (err.code === "config_invalid" || err.code === "invalid_config") {
    return exitCodes.configInvalid;
  }
  if (err.status === 412 || err.code === "idempotency_key_reused") {
    return exitCodes.conflict;
  }
  if (err.code === "workspace_failed" || err.status === 503) {
    return exitCodes.workspaceUnavailable;
  }
  return exitCodes.apiError;
};
var describe = (err) => {
  if (err instanceof CloudApiError) {
    return `${err.message}${err.requestId === void 0 ? "" : ` (request ${err.requestId})`}`;
  }
  return err instanceof Error ? err.message : String(err);
};

// src/login.ts
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
var same = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
var page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;margin:4rem auto;max-width:32rem"><h1>${title}</h1><p>${text}</p></body></html>`;
var listen = async (state) => {
  let settle;
  const code2 = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  code2.catch(() => void 0);
  const server = createServer((req, res) => {
    const answer = (status, title, text) => {
      res.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        connection: "close"
      });
      res.end(page(title, text));
    };
    let url;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      answer(400, "Not found", "There's nothing here.");
      return;
    }
    if (req.method !== "GET" || url.pathname !== "/callback") {
      answer(404, "Not found", "There's nothing here.");
      return;
    }
    if (!same(url.searchParams.get("state") ?? "", state)) {
      answer(
        400,
        "That isn't this login",
        "Use the link the terminal printed last."
      );
      return;
    }
    const got = url.searchParams.get("code");
    if (got === null) {
      answer(200, "Login cancelled", "You can close this tab.");
      settle.reject(
        new Failure(
          exitCodes.unauthorized,
          "The login was cancelled in the browser."
        )
      );
      return;
    }
    answer(
      200,
      "Back to your terminal",
      "oc-cloud is finishing the login there. You can close this tab."
    );
    settle.resolve(got);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    port: server.address().port,
    code: code2,
    close: () => {
      server.close();
      server.closeIdleConnections();
    }
  };
};
var request = async ({ apiUrl, fetch: fetch2, userAgent }, path3, body) => {
  const res = await fetch2(
    new Request(`${apiUrl}${path3}`, {
      method: body === void 0 ? "GET" : "POST",
      headers: {
        "user-agent": userAgent,
        ...body === void 0 ? {} : { "content-type": "application/json" }
      },
      ...body === void 0 ? {} : { body: JSON.stringify(body) }
    })
  );
  const answer = await res.json().catch(() => void 0);
  if (!res.ok) throw new CloudApiError(res.status, answer, res.headers);
  return answer;
};
var revoke = async ({ apiUrl, fetch: fetch2, userAgent, retrying, until }, { id, token }) => {
  const client = createCloudClient({
    baseUrl: apiUrl,
    token,
    userAgent,
    fetch: fetch2
  });
  try {
    await retrying(
      "revoking the credential",
      () => client.credentials.revoke(id),
      until
    );
  } catch (err) {
    if (!(err instanceof CloudApiError) || err.status !== 401) throw err;
  }
};
var login = async (context, { browser }) => {
  const { apiUrl, login: deps, log, retrying, until, waitMs } = context;
  const previous = await deps.store.get(apiUrl);
  const { url: dashboard } = await retrying(
    "finding the dashboard",
    () => request(context, "/v1/cli-login"),
    until
  );
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(24).toString("base64url");
  const listener = browser ? await listen(state) : void 0;
  const stop = new AbortController();
  let timer;
  let code2;
  try {
    const url = new URL(dashboard);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Failure(
        exitCodes.apiError,
        "The API didn't say where its dashboard is."
      );
    }
    url.search = new URLSearchParams({
      challenge: createHash("sha256").update(verifier).digest("base64url"),
      name: `oc-cloud on ${deps.hostname}`.slice(0, 100),
      ...listener === void 0 ? {} : { state, port: String(listener.port) }
    }).toString();
    log(`Approve this login in your browser:

  ${url.toString()}

`);
    if (listener !== void 0) {
      await deps.openBrowser(url.toString()).catch(() => {
        log("Couldn't open a browser: open the link yourself.\n");
      });
      log(
        "Waiting for the browser. If it's on another machine, stop this and run `oc-cloud login --no-browser`.\n"
      );
    }
    const late = new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(
          new Failure(exitCodes.timedOut, "Nobody approved the login in time.")
        );
      }, waitMs);
    });
    code2 = await Promise.race([
      listener?.code ?? deps.ask("Paste the code it shows: ", stop.signal),
      late
    ]);
  } finally {
    clearTimeout(timer);
    stop.abort();
    listener?.close();
  }
  const issued = await retrying(
    "finishing the login",
    () => request(context, "/v1/cli-login/token", {
      code: code2.trim(),
      verifier
    }),
    until + waitMs
  );
  const { id, name, role, workspaceIds, expiresAt } = issued.credential;
  try {
    await deps.store.set(apiUrl, { id, token: issued.token, name, expiresAt });
  } catch (err) {
    await revoke(context, { id, token: issued.token }).catch(() => void 0);
    throw err;
  }
  if (previous !== void 0) {
    await revoke(context, previous).catch((err) => {
      log(
        `The credential this replaces (${previous.name}) is still live: ${describe(err)}. Revoke it in the dashboard.
`
      );
    });
  }
  log(
    `Logged in. The credential is in ${deps.store.file} and expires on ${expiresAt.slice(0, 10)}.
`
  );
  return { apiUrl, credentialId: id, name, role, workspaceIds, expiresAt };
};
var logout = async (context) => {
  const { apiUrl, login: deps, log } = context;
  const stored = await deps.store.get(apiUrl);
  if (stored === void 0) {
    log(`Not logged in to ${apiUrl}.
`);
    return;
  }
  try {
    await revoke(context, stored);
  } catch (err) {
    log(
      `The credential wasn't revoked, so it's still in ${deps.store.file}. Try again, or revoke "${stored.name}" in the dashboard and delete the file.
`
    );
    throw err;
  }
  await deps.store.remove(apiUrl);
  log("Logged out: the credential is revoked and removed.\n");
};

// src/oidc.ts
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var early = 6e4;
var githubIdentity = ({
  apiUrl,
  trustId: named,
  env,
  fetch: fetch2,
  userAgent,
  now
}) => {
  if (!uuid.test(named)) {
    throw new Failure(
      exitCodes.usage,
      "OC_OIDC_TRUST isn't a CI trust's id. Copy it from the dashboard's API credentials page."
    );
  }
  const trustId = named.toLowerCase();
  const requestUrl = env("ACTIONS_ID_TOKEN_REQUEST_URL");
  const requestToken = env("ACTIONS_ID_TOKEN_REQUEST_TOKEN");
  if (requestUrl === void 0 || requestToken === void 0) {
    throw new Failure(
      exitCodes.usage,
      "OC_OIDC_TRUST is set, but this job can't ask GitHub for an identity token. Give it `permissions: id-token: write` (a pull request from a fork never has it)."
    );
  }
  const identityToken = async () => {
    const url = new URL(requestUrl);
    url.searchParams.set("audience", trustAudience(trustId));
    const res = await fetch2(
      new Request(url, {
        headers: {
          authorization: `Bearer ${requestToken}`,
          accept: "application/json",
          "user-agent": userAgent
        }
      })
    );
    const body = await res.json().catch(() => void 0);
    if (res.ok && typeof body?.value === "string") return body.value;
    throw new CloudApiError(
      res.ok || res.status >= 500 ? 502 : res.status,
      {
        error: "id_token_unavailable",
        message: `GitHub didn't give this job an identity token (it answered ${String(res.status)}).`
      },
      res.headers
    );
  };
  const exchange = async () => {
    const asked = now();
    const { token, credential } = await exchangeOidcToken({
      baseUrl: apiUrl,
      trustId,
      token: await identityToken(),
      fetch: fetch2,
      userAgent
    });
    const lasts = Date.parse(credential.expiresAt) - Date.parse(credential.createdAt);
    return { token, until: asked + lasts - early };
  };
  let current;
  return async () => {
    const held = await current?.catch(() => void 0);
    if (held !== void 0 && now() < held.until) return held.token;
    const next = exchange();
    current = next;
    return (await next).token;
  };
};

// src/transcript.ts
var fields = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
var list = (value) => Array.isArray(value) ? value.map(fields) : [];
var str = (value) => typeof value === "string" ? value : "";
var clipAt = 2e3;
var clip = (text) => text.length <= clipAt ? text : `${text.slice(0, clipAt)} \u2026 (${String(text.length - clipAt)} more characters: --json has them)`;
var printable = (text) => text.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
var textOf = (content) => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return list(content).map((b) => typeof b.text === "string" ? b.text : `[${str(b.type)}]`).join("\n");
  }
  return content === void 0 || content === null ? "" : JSON.stringify(content);
};
var inputOf = (input) => typeof input === "string" ? input : input === void 0 || input === null ? "" : JSON.stringify(input);
var renderTranscript = (transcript) => {
  const out = [];
  const open = /* @__PURE__ */ new Map();
  const say = (label, text, indent = "") => {
    const body = printable(text).trim();
    out.push(
      `${label}${body === "" ? "" : ` ${body}`}`.split("\n").map((line, i) => i === 0 ? indent + line : `${indent}  ${line}`).join("\n")
    );
  };
  const message = (who, text, indent = "") => {
    if (text.trim() === "") return;
    say(`${who}:`, who === "assistant" ? text : clip(text), indent);
  };
  const call = (id, name, input, indent = "") => {
    open.set(id, name);
    say(`tool ${printable(name)}:`, clip(inputOf(input)), indent);
  };
  const result = (id, text, failed, indent = "") => {
    const name = open.get(id);
    open.delete(id);
    const of = name === void 0 ? "" : ` (${printable(name)})`;
    say(
      `${failed ? "ERROR" : "result"}${of}:`,
      failed ? text : clip(text),
      `${indent}  `
    );
  };
  const claude = (line) => {
    const indent = str(line.parent_tool_use_id) === "" ? "" : "    ";
    if (line.type === "system") {
      if (line.subtype === "init") {
        say("session started", str(line.model), indent);
      }
      return;
    }
    if (line.type === "result") {
      const failed = line.is_error === true;
      const about = [
        str(line.subtype),
        ...typeof line.num_turns === "number" ? [`${String(line.num_turns)} model turns`] : [],
        ...typeof line.total_cost_usd === "number" ? [`$${line.total_cost_usd.toFixed(4)} session cost`] : []
      ].filter((s) => s !== "");
      const why = failed ? [
        str(line.result),
        ...Array.isArray(line.errors) ? line.errors : []
      ].map(inputOf).filter((s) => s !== "").join("\n") : "";
      say(
        `${failed ? "ERROR: " : ""}turn ended (${about.join(", ")})`,
        why,
        indent
      );
      return;
    }
    const who = str(line.type);
    const { content } = fields(line.message);
    if (typeof content === "string") {
      message(who, content, indent);
      return;
    }
    for (const b of list(content)) {
      if (b.type === "text") message(who, str(b.text), indent);
      else if (b.type === "thinking") {
        message("thinking", str(b.thinking), indent);
      } else if (b.type === "tool_use") {
        call(str(b.id), str(b.name), b.input, indent);
      } else if (b.type === "tool_result") {
        result(
          str(b.tool_use_id),
          textOf(b.content),
          b.is_error === true,
          indent
        );
      }
    }
  };
  const chat = (line) => {
    const text = textOf(line.content);
    if (line.role === "tool") {
      result(str(line.tool_call_id), text, text.startsWith("error:"));
      return;
    }
    message(str(line.role), text);
    for (const c of list(line.tool_calls)) {
      const f = fields(c.function);
      call(str(c.id), str(f.name), f.arguments);
    }
  };
  const codex = (line) => {
    if (line.type === "error") say("ERROR:", str(line.message));
    if (line.type === "turn.failed") {
      say("ERROR: turn failed:", str(fields(line.error).message));
    }
    if (line.type === "turn.completed") say("turn ended", "");
    if (line.type !== "item.started" && line.type !== "item.completed") return;
    const done = line.type === "item.completed";
    const item = fields(line.item);
    const id = str(item.id);
    const failed = item.status === "failed" || item.status === "declined";
    const tool = (name, input, text, error = failed) => {
      if (!done || !open.has(id)) call(id, name, input);
      if (done) result(id, text, error);
    };
    switch (item.type) {
      case "agent_message":
        if (done) message("assistant", str(item.text));
        break;
      case "reasoning":
        if (done) message("thinking", str(item.text));
        break;
      case "error":
        if (done) say("ERROR:", str(item.message));
        break;
      case "command_execution": {
        const code2 = item.exit_code;
        const bad = failed || typeof code2 === "number" && code2 !== 0;
        tool(
          "command",
          item.command,
          `${bad ? `${str(item.status)}${typeof code2 === "number" ? `, exit ${String(code2)}` : ""}
` : ""}${str(item.aggregated_output)}`,
          bad
        );
        break;
      }
      case "mcp_tool_call":
        tool(
          `${str(item.server)}.${str(item.tool)}`,
          item.arguments,
          str(fields(item.error).message) || textOf(fields(item.result).content)
        );
        break;
      case "file_change":
        tool("file_change", item.changes, str(item.status));
        break;
      case "todo_list":
        break;
      default: {
        const { id: _id, type, status, ...rest } = item;
        tool(str(type), rest, str(status));
      }
    }
  };
  for (const raw of transcript.split("\n")) {
    let line;
    try {
      line = fields(JSON.parse(raw));
    } catch {
      continue;
    }
    const type = str(line.type);
    if (typeof line.role === "string") chat(line);
    else if (["system", "user", "assistant", "result"].includes(type)) {
      claude(line);
    } else if (type === "error" || /^(thread|turn|item)\./.test(type)) {
      codex(line);
    }
  }
  for (const name of open.values()) {
    say(`no result (${printable(name)}):`, "the turn ended first", "  ");
  }
  if (out.length === 0) return printable(transcript);
  return `${out.join("\n")}
`;
};

// src/cli.ts
var defaultApiUrl = "https://api.app.openconduit.net";
var usage = `oc-cloud: Open Conduit Cloud from CI, through the public API.

\`oc-cloud login\` gets a credential through your browser and keeps it for you.
In GitHub Actions, set OC_OIDC_TRUST to a CI trust's id and give the job
\`permissions: id-token: write\`: no secret is needed. Anywhere else, set
OC_API_TOKEN (an occ_\u2026 machine credential): it always wins, and is never taken
from a flag. The API is OC_API_URL or --api-url (${defaultApiUrl}).
The workspace is --workspace or OC_WORKSPACE: an id, a slug or an exact name.

  oc-cloud login [--no-browser] [--timeout 10m]
  oc-cloud logout
  oc-cloud workspace list
  oc-cloud workspace get
  oc-cloud workspace ensure --name NAME [--timeout 15m]
  oc-cloud config get
  oc-cloud config validate (--file CONFIG.json | --scope-file SCOPE.json\u2026)
  oc-cloud config apply    (--file CONFIG.json | --scope-file SCOPE.json\u2026) [--timeout 5m]
  oc-cloud work submit --scope ID --kind KIND --binding NAME
                       (--title T [--body B | --body-file F] | --context-file F)
                       [--correlation SOURCE=ID\u2026] [--idempotency-key KEY]
  oc-cloud work wait ID [--timeout 30m] [--every 10s] [--cancel-on-timeout]
                        [--accept-handoff] [--fail-fast]
  oc-cloud work result ID [--result-file F] [--artifacts-dir DIR]
  oc-cloud work run    (submit's options, wait's options, result's options)
  oc-cloud work cancel ID [--reason TEXT]
  oc-cloud work list [--scope ID] [--state STATE[,STATE\u2026]] [--kind KIND]
                     [--limit 50] [--cursor NEXT]
  oc-cloud work get ID
  oc-cloud work runs ID
  oc-cloud work log ID [--run N] [--json]
  oc-cloud results [--month YYYY-MM]
  oc-cloud --version

A Work's ID can also be its URL in the dashboard, which names the workspace
too.

Exit codes: 0 done, 1 Work failed, 2 cancelled, 3 timed out, 4 handed back,
5 config invalid, 6 conflict, 7 workspace unavailable, 8 credential refused,
9 not found, 10 other API error, 64 usage.
`;
var options = {
  "api-url": { type: "string" },
  workspace: { type: "string" },
  timeout: { type: "string" },
  every: { type: "string" },
  name: { type: "string" },
  file: { type: "string" },
  "scope-file": { type: "string", multiple: true },
  scope: { type: "string" },
  kind: { type: "string" },
  binding: { type: "string" },
  title: { type: "string" },
  body: { type: "string" },
  "body-file": { type: "string" },
  "context-file": { type: "string" },
  correlation: { type: "string", multiple: true },
  "idempotency-key": { type: "string" },
  "cancel-on-timeout": { type: "boolean" },
  "accept-handoff": { type: "boolean" },
  "fail-fast": { type: "boolean" },
  "result-file": { type: "string" },
  "artifacts-dir": { type: "string" },
  reason: { type: "string" },
  "no-browser": { type: "boolean" },
  state: { type: "string" },
  limit: { type: "string" },
  cursor: { type: "string" },
  run: { type: "string" },
  month: { type: "string" },
  json: { type: "boolean" },
  token: { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" }
};
var parseDuration = (text) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text.trim());
  if (m === null) {
    throw new Failure(exitCodes.usage, `not a duration: ${text}`);
  }
  const n = Number(m[1]);
  const unit = m[2] ?? "s";
  const ms = { ms: 1, s: 1e3, m: 6e4, h: 36e5 }[unit] ?? 1e3;
  return Math.round(n * ms);
};
var uuid2 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var finished = /* @__PURE__ */ new Set(["completed", "failed", "cancelled"]);
var handBack = /* @__PURE__ */ new Set(["handoff"]);
var defaultWorkKey = (env, body) => {
  const {
    GITHUB_REPOSITORY,
    GITHUB_RUN_ID,
    GITHUB_RUN_ATTEMPT,
    GITHUB_JOB,
    RUNNER_NAME
  } = env;
  if (GITHUB_RUN_ID === void 0 || GITHUB_RUN_ID === "") return void 0;
  const attempt = GITHUB_RUN_ATTEMPT ?? "1";
  const digest = createHash2("sha256").update(
    JSON.stringify([
      GITHUB_REPOSITORY ?? "",
      GITHUB_RUN_ID,
      attempt,
      GITHUB_JOB ?? "",
      RUNNER_NAME ?? "",
      body
    ])
  ).digest("hex");
  return ["gh", GITHUB_RUN_ID.slice(0, 20), attempt.slice(0, 5), digest].join(
    ":"
  );
};
var resultOf = (run) => {
  const payload = run?.outcome?.data;
  if (payload?.schema !== "core.turn.v1") return payload?.data ?? null;
  const declared = payload.data;
  return declared?.result ?? null;
};
var latest = (runs) => runs.reduce(
  (best, r) => best === void 0 || r.attempt >= best.attempt ? r : best,
  void 0
);
var parseWorkUrl = (text) => {
  try {
    const url = new URL(text);
    const tryRun = /^\/workspaces\/([^/]+)\/try\/([^/]+)\/?$/.exec(
      url.pathname
    );
    if (tryRun?.[1] !== void 0 && tryRun[2] !== void 0) {
      return {
        workspace: decodeURIComponent(tryRun[1]),
        workId: decodeURIComponent(tryRun[2])
      };
    }
    const id = url.searchParams.get("id");
    const slug = url.hostname.split(".")[0];
    if (/^\/work(\/|$)/.test(url.pathname) && id && slug) {
      return { workspace: slug, workId: id };
    }
  } catch {
  }
  throw new Failure(
    exitCodes.usage,
    `Not a Work's URL: ${text}. It looks like https://<workspace>.<domain>/work?id=\u2026.`
  );
};
var transcriptsOf = (run) => {
  const all = [
    ...run.segments.flatMap((s) => s.artifacts ?? []),
    ...run.artifacts ?? []
  ].filter((a) => a.kind === "transcript");
  return [...new Map(all.map((a) => [a.id, a])).values()];
};
var runCli = async (argv, deps) => {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options, allowPositionals: true });
  } catch (err) {
    deps.log(`${err instanceof Error ? err.message : String(err)}

${usage}`);
    return exitCodes.usage;
  }
  const { values: v, positionals } = parsed;
  const [noun, verb, ...rest] = positionals;
  if (v.version === true) {
    deps.out(`${deps.version ?? "0.0.0-dev"}
`);
    return exitCodes.ok;
  }
  if (v.help === true || noun === void 0 || noun === "help") {
    deps.log(usage);
    return noun === void 0 && v.help !== true ? exitCodes.usage : exitCodes.ok;
  }
  const env = (name) => {
    const value = deps.env[name];
    return value === void 0 || value === "" ? void 0 : value;
  };
  const githubOutput = async (pairs) => {
    const file = env("GITHUB_OUTPUT");
    if (file === void 0) return;
    await deps.appendFile(
      file,
      Object.entries(pairs).map(([k, value]) => `${k}=${value.replace(/[\r\n]+/g, " ")}
`).join("")
    );
  };
  const summary = async (line) => {
    const file = env("GITHUB_STEP_SUMMARY");
    if (file !== void 0) await deps.appendFile(file, `${line}
`);
  };
  const print = (value) => {
    deps.out(`${JSON.stringify(value, null, 2)}
`);
  };
  let usingLogin = false;
  try {
    if (v.token !== void 0) {
      throw new Failure(
        exitCodes.usage,
        "--token isn't accepted: a flag ends up in logs and the process list. Run `oc-cloud login`, or in CI put the credential in OC_API_TOKEN, from your CI's secrets."
      );
    }
    const apiUrl = (v["api-url"] ?? env("OC_API_URL") ?? defaultApiUrl).replace(
      /\/+$/,
      ""
    );
    const userAgent = "oc-cloud-ci";
    const timeoutMs = (fallback) => parseDuration(v.timeout ?? fallback);
    const retrying = async (what, call, until) => {
      let backoff = 1e3;
      for (; ; ) {
        try {
          return await call();
        } catch (err) {
          const again = err instanceof CloudApiError && retryable(err) || err instanceof TypeError;
          if (!again || now() >= until) throw err;
          const asked = err instanceof CloudApiError && err.retryAfter !== void 0 ? err.retryAfter * 1e3 : backoff;
          const wait2 = Math.max(250, Math.min(asked, until - now()));
          deps.log(
            `${what}: ${describe(err)}; trying again in ${String(Math.ceil(wait2 / 1e3))}s
`
          );
          await sleep(wait2);
          backoff = Math.min(backoff * 2, 3e4);
        }
      }
    };
    if (positionals.length === 1 && (noun === "login" || noun === "logout")) {
      if (deps.login === void 0) {
        throw new Failure(exitCodes.usage, `${noun} isn't available here.`);
      }
      const context = {
        apiUrl,
        login: deps.login,
        log: deps.log,
        fetch: deps.fetch ?? ((request2) => fetch(request2)),
        userAgent,
        retrying,
        until: now() + 6e4,
        waitMs: timeoutMs("10m")
      };
      if (noun === "login") {
        print(await login(context, { browser: v["no-browser"] !== true }));
      } else {
        await logout(context);
      }
      for (const name of ["OC_API_TOKEN", "OC_OIDC_TRUST"]) {
        if (env(name) !== void 0) {
          deps.log(`${name} is set, and is used instead of a login.
`);
        }
      }
      return exitCodes.ok;
    }
    const given = env("OC_API_TOKEN");
    const trust = env("OC_OIDC_TRUST");
    const identity = given === void 0 && trust !== void 0 ? githubIdentity({
      apiUrl,
      trustId: trust,
      env,
      fetch: deps.fetch ?? ((request2) => fetch(request2)),
      userAgent,
      now
    }) : void 0;
    const stored = given === void 0 && identity === void 0 ? await deps.login?.store.get(apiUrl) : void 0;
    const token = given ?? identity ?? stored?.token;
    if (token === void 0) {
      throw new Failure(
        exitCodes.usage,
        "There's no credential: run `oc-cloud login`, or in CI set OC_OIDC_TRUST to a CI trust's id (GitHub Actions), or OC_API_TOKEN to a machine credential (occ_\u2026) from your CI's secrets."
      );
    }
    usingLogin = stored !== void 0;
    const client = createCloudClient({
      baseUrl: apiUrl,
      token,
      userAgent,
      ...deps.fetch === void 0 ? {} : { fetch: deps.fetch }
    });
    const workspaceOf = async (until, named = v.workspace ?? env("OC_WORKSPACE")) => {
      if (named === void 0) {
        throw new Failure(
          exitCodes.usage,
          "Name the workspace with --workspace or OC_WORKSPACE (its id, slug or exact name)."
        );
      }
      if (uuid2.test(named)) {
        return retrying(
          "reading the workspace",
          () => client.workspaces.get(named),
          until
        );
      }
      const { workspaces } = await retrying(
        "listing workspaces",
        () => client.workspaces.list(),
        until
      );
      const bySlug = workspaces.filter((w) => w.slug === named);
      const byFormer = workspaces.filter((w) => w.formerSlugs.includes(named));
      const byName = workspaces.filter((w) => w.name === named);
      const staying = byName.filter((w) => w.status !== "stopping");
      const matches = [bySlug, byFormer, staying].find((found) => found.length > 0) ?? byName;
      const [only, ...others] = matches;
      if (only === void 0) {
        throw new Failure(
          exitCodes.notFound,
          `No workspace this credential can see is called ${named}.`
        );
      }
      if (others.length > 0) {
        throw new Failure(
          exitCodes.usage,
          `More than one workspace is called ${named}: name it by id (${matches.map((w) => w.id).join(", ")}).`
        );
      }
      return only;
    };
    const ready = async (w, until) => {
      let current = w;
      for (; ; ) {
        if (current.status === "ready") return current;
        if (current.status === "failed" || current.status === "stopping") {
          throw new Failure(
            exitCodes.workspaceUnavailable,
            `The workspace ${current.slug} is ${current.status}.`
          );
        }
        if (now() >= until) {
          throw new Failure(
            exitCodes.workspaceUnavailable,
            `The workspace ${current.slug} is still ${current.status}.`
          );
        }
        deps.log(`The workspace ${current.slug} is ${current.status}\u2026
`);
        await sleep(Math.min(5e3, Math.max(250, until - now())));
        current = await retrying(
          "reading the workspace",
          () => client.workspaces.get(w.id),
          until
        );
      }
    };
    const readJson = async (file) => {
      try {
        return JSON.parse(await deps.readFile(file));
      } catch (err) {
        throw new Failure(
          exitCodes.usage,
          `Couldn't read ${file} as JSON: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    };
    const desired = async (current) => {
      const scopeFiles = v["scope-file"] ?? [];
      if (v.file === void 0 === (scopeFiles.length === 0)) {
        throw new Failure(
          exitCodes.usage,
          "Give either --file (a whole config) or --scope-file (one scope each, merged by id)."
        );
      }
      if (v.file !== void 0) {
        const whole = await readJson(v.file);
        if (typeof whole !== "object" || whole === null || Array.isArray(whole)) {
          throw new Failure(
            exitCodes.usage,
            `${v.file} isn't a config object.`
          );
        }
        return whole;
      }
      const scopes = Array.isArray(current.scopes) ? [...current.scopes] : [];
      for (const file of scopeFiles) {
        const scope = await readJson(file);
        const id = scope?.id;
        if (typeof id !== "string" || id === "") {
          throw new Failure(
            exitCodes.usage,
            `${file} isn't a scope with an id.`
          );
        }
        const at = scopes.findIndex((s) => s.id === id);
        if (at === -1) scopes.push(scope);
        else scopes[at] = scope;
      }
      return { ...current, scopes };
    };
    const command = `${noun} ${verb ?? ""}`.trim();
    const one = (what) => {
      const id = rest[0];
      if (id === void 0 || rest.length > 1) {
        throw new Failure(exitCodes.usage, `${command} takes one ${what}.`);
      }
      return id;
    };
    const workOf = async (until) => {
      const named = one("Work id or URL");
      if (!/^https?:\/\//i.test(named)) {
        return { w: await workspaceOf(until), workId: named };
      }
      const { workspace, workId } = parseWorkUrl(named);
      return { w: await workspaceOf(until, workspace), workId };
    };
    const count = (name) => {
      const value = v[name];
      if (value === void 0) return void 0;
      if (!/^[1-9]\d*$/.test(value)) {
        throw new Failure(
          exitCodes.usage,
          `--${name} takes a number from 1, not ${value}.`
        );
      }
      return Number(value);
    };
    const required = (name) => {
      const value = v[name];
      if (typeof value !== "string" || value === "") {
        throw new Failure(exitCodes.usage, `${command} needs --${name}.`);
      }
      return value;
    };
    const submit = async (wsId, until) => {
      let context;
      if (v["context-file"] !== void 0) {
        context = await readJson(v["context-file"]);
      } else {
        const body2 = v["body-file"] !== void 0 ? await deps.readFile(v["body-file"]) : v.body ?? "";
        context = {
          schema: "operator.task.v1",
          data: { title: required("title"), body: body2 }
        };
      }
      const correlationKeys = (v.correlation ?? []).map((c) => {
        const at = c.indexOf("=");
        if (at < 1 || at === c.length - 1) {
          throw new Failure(
            exitCodes.usage,
            `--correlation takes SOURCE=ID, not ${c}.`
          );
        }
        return { source: c.slice(0, at), externalId: c.slice(at + 1) };
      });
      const body = {
        scopeId: required("scope"),
        kind: required("kind"),
        binding: required("binding"),
        ...context === void 0 ? {} : { context },
        ...correlationKeys.length === 0 ? {} : { correlationKeys }
      };
      const key = v["idempotency-key"] ?? defaultWorkKey(deps.env, body);
      if (key === void 0) {
        throw new Failure(
          exitCodes.usage,
          "Give --idempotency-key: outside GitHub Actions there's no run id to make one from, and without one a retry could submit twice."
        );
      }
      const created = await retrying(
        "submitting the Work",
        () => client.work.create(wsId, body, { idempotencyKey: key }),
        until
      );
      deps.log(`Submitted ${created.work.id} (key ${key}).
`);
      await githubOutput({ "work-id": created.work.id });
      return created.work;
    };
    const wait = async (client2, wsId, workId, until) => {
      const every = parseDuration(v.every ?? "10s");
      let lastState = "";
      for (; ; ) {
        const graceful = Math.max(until, now() + 1);
        const work = await retrying(
          "reading the Work",
          () => client2.work.get(wsId, workId),
          graceful
        );
        if (work.state !== lastState) {
          deps.log(`${workId}: ${work.state}
`);
          lastState = work.state;
        }
        const runs = work.state === "running" ? [] : (await retrying(
          "reading the Work's runs",
          () => client2.work.runs(wsId, workId),
          graceful
        )).runs;
        const last = latest(runs);
        const outcome = last?.outcome;
        const said = outcome?.summary ?? outcome?.kind ?? "";
        if (work.state === "completed") {
          return {
            work,
            runs,
            code: exitCodes.ok,
            reason: said || "completed"
          };
        }
        if (work.state === "failed") {
          return {
            work,
            runs,
            code: exitCodes.workFailed,
            reason: said || "failed"
          };
        }
        if (work.state === "cancelled") {
          return {
            work,
            runs,
            code: exitCodes.workCancelled,
            reason: said || "cancelled"
          };
        }
        if (work.state === "waiting" && outcome !== void 0 && outcome !== null && handBack.has(outcome.kind) && last?.finishedAt !== null) {
          return {
            work,
            runs,
            code: v["accept-handoff"] === true ? exitCodes.ok : exitCodes.handedBack,
            reason: `handed back: ${said}`
          };
        }
        if (!finished.has(work.state) && last?.state === "failed" && last.finishedAt !== null && (v["fail-fast"] === true || last.retry?.exhausted === true || last.retry?.blocked === true)) {
          const why = v["fail-fast"] === true ? "an attempt failed (--fail-fast)" : last.retry?.blocked === true ? `retries are blocked${last.retry.blockedReason === null ? "" : `: ${last.retry.blockedReason}`}` : "the retries are used up";
          return {
            work,
            runs,
            code: exitCodes.workFailed,
            reason: `${said || "failed"}; ${why}`
          };
        }
        if (now() >= until) {
          if (v["cancel-on-timeout"] === true) {
            await retrying(
              "cancelling the Work",
              () => client2.work.cancel(wsId, workId, "timed out in CI"),
              now() + 6e4
            );
            deps.log(`Cancelled ${workId}: it ran past --timeout.
`);
          }
          return {
            work,
            runs,
            code: exitCodes.timedOut,
            reason: `still ${work.state} when the time ran out`
          };
        }
        await sleep(Math.max(250, Math.min(every, until - now())));
      }
    };
    const download = async (wsId, a, until) => {
      const { bytes } = await retrying(
        "reading an artifact",
        () => client.work.artifact(wsId, a.id),
        until
      );
      if (a.sha256 !== null && createHash2("sha256").update(bytes).digest("hex") !== a.sha256) {
        throw new Failure(
          exitCodes.apiError,
          `The artifact ${a.id} didn't match its checksum.`
        );
      }
      return bytes;
    };
    const collect = async (wsId, workId, runs, until) => {
      const last = latest(runs);
      const result = resultOf(last);
      if (v["result-file"] !== void 0) {
        await deps.writeFile(
          v["result-file"],
          typeof result === "string" ? result : `${JSON.stringify(result, null, 2)}
`
        );
      }
      const saved = [];
      const dir = v["artifacts-dir"];
      if (dir !== void 0) {
        await deps.mkdir(dir);
        for (const a of last?.artifacts ?? []) {
          const bytes = await download(wsId, a, until);
          const file = path.join(dir, a.id.replace(/[^\w.-]+/g, "_"));
          await deps.writeFile(file, bytes);
          saved.push({
            id: a.id,
            file,
            size: bytes.byteLength,
            mediaType: a.mediaType
          });
        }
      }
      return {
        workId,
        outcome: last?.outcome ? { kind: last.outcome.kind, summary: last.outcome.summary } : null,
        result,
        artifacts: saved
      };
    };
    const report = async (waited, extra = {}) => {
      const outcome = latest(waited.runs)?.outcome;
      print({
        workId: waited.work.id,
        state: waited.work.state,
        exitCode: waited.code,
        reason: waited.reason,
        outcome: outcome ? { kind: outcome.kind, summary: outcome.summary } : null,
        runs: waited.runs.length,
        ...extra
      });
      await githubOutput({
        "work-id": waited.work.id,
        state: waited.work.state,
        outcome: outcome?.kind ?? ""
      });
      const mark = waited.code === exitCodes.ok ? "\u2713" : "\u2717";
      await summary(
        `${mark} Work \`${waited.work.id}\`: ${waited.work.state} (${waited.reason.replace(/\s+/g, " ").slice(0, 300)})`
      );
      if (waited.code !== exitCodes.ok) {
        deps.log(`${waited.work.id}: ${waited.reason}
`);
      }
      return waited.code;
    };
    switch (command) {
      case "workspace list": {
        const until = now() + timeoutMs("2m");
        print(
          await retrying(
            "listing workspaces",
            () => client.workspaces.list(),
            until
          )
        );
        return exitCodes.ok;
      }
      case "workspace get": {
        const until = now() + timeoutMs("2m");
        const w = await workspaceOf(until);
        await githubOutput({ "workspace-id": w.id, "workspace-slug": w.slug });
        print(w);
        return exitCodes.ok;
      }
      case "workspace ensure": {
        const until = now() + timeoutMs("15m");
        const name = required("name");
        const { workspaces } = await retrying(
          "listing workspaces",
          () => client.workspaces.list(),
          until
        );
        const named = workspaces.filter(
          (w2) => w2.name === name && w2.status !== "stopping"
        );
        if (named.length > 1) {
          throw new Failure(
            exitCodes.usage,
            `More than one workspace is called ${name}.`
          );
        }
        const found = named[0] ?? await retrying(
          "making the workspace",
          () => client.workspaces.create(
            { name },
            {
              idempotencyKey: v["idempotency-key"] ?? `ensure:${createHash2("sha256").update(name).digest("hex").slice(0, 32)}`
            }
          ),
          until
        );
        const w = await ready(found, until);
        await githubOutput({ "workspace-id": w.id, "workspace-slug": w.slug });
        print(w);
        return exitCodes.ok;
      }
      case "config get": {
        const until = now() + timeoutMs("5m");
        const w = await ready(await workspaceOf(until), until);
        print(
          await retrying(
            "reading the config",
            () => client.config.get(w.id),
            until
          )
        );
        return exitCodes.ok;
      }
      case "config validate": {
        const until = now() + timeoutMs("5m");
        const w = await ready(await workspaceOf(until), until);
        const current = v.file === void 0 ? (await retrying(
          "reading the config",
          () => client.config.get(w.id),
          until
        )).config : {};
        const next = await desired(current);
        const checked = await retrying(
          "validating the config",
          () => client.config.validate(w.id, next),
          until
        );
        print(checked);
        if (!checked.valid) {
          deps.log("The config isn't valid.\n");
          return exitCodes.configInvalid;
        }
        return exitCodes.ok;
      }
      case "config apply": {
        const until = now() + timeoutMs("5m");
        const w = await ready(await workspaceOf(until), until);
        const merging = v.file === void 0;
        for (let attempt = 1; ; attempt += 1) {
          const current = await retrying(
            "reading the config",
            () => client.config.get(w.id),
            until
          );
          const next = await desired(current.config);
          const checked = await retrying(
            "validating the config",
            () => client.config.validate(w.id, next),
            until
          );
          if (!checked.valid) {
            print(checked);
            deps.log("The config isn't valid: nothing was applied.\n");
            return exitCodes.configInvalid;
          }
          try {
            const applied = await retrying(
              "applying the config",
              () => client.config.apply(w.id, next, {
                generation: current.generation
              }),
              until
            );
            deps.log(
              applied.applied ? `Applied: generation ${current.generation} \u2192 ${applied.generation}.
` : "Nothing to apply: the workspace already runs this config.\n"
            );
            await githubOutput({
              applied: String(applied.applied),
              generation: applied.generation
            });
            print(applied);
            return exitCodes.ok;
          } catch (err) {
            const conflict = err instanceof CloudApiError && err.status === 412;
            if (!conflict || !merging || attempt >= 5) throw err;
            deps.log("The config changed meanwhile: merging again.\n");
          }
        }
      }
      case "results": {
        const until = now() + timeoutMs("2m");
        const w = await workspaceOf(until);
        print(
          await retrying(
            "reading the results",
            () => client.results(w.id, v.month),
            until
          )
        );
        return exitCodes.ok;
      }
      case "work submit": {
        const until = now() + timeoutMs("10m");
        const w = await ready(await workspaceOf(until), until);
        print(await submit(w.id, until));
        return exitCodes.ok;
      }
      case "work wait": {
        const until = now() + timeoutMs("30m");
        const { w, workId } = await workOf(until);
        return await report(await wait(client, w.id, workId, until));
      }
      case "work result": {
        const until = now() + timeoutMs("5m");
        const { w, workId } = await workOf(until);
        const { runs } = await retrying(
          "reading the Work's runs",
          () => client.work.runs(w.id, workId),
          until
        );
        print(await collect(w.id, workId, runs, until));
        return exitCodes.ok;
      }
      case "work run": {
        const until = now() + timeoutMs("30m");
        const w = await ready(await workspaceOf(until), until);
        const work = await submit(w.id, until);
        const waited = await wait(client, w.id, work.id, until);
        const collected = waited.code === exitCodes.timedOut ? void 0 : await collect(
          w.id,
          work.id,
          waited.runs,
          Math.max(until, now() + 12e4)
        );
        return await report(
          waited,
          collected === void 0 ? {} : { result: collected.result, artifacts: collected.artifacts }
        );
      }
      case "work cancel": {
        const until = now() + timeoutMs("2m");
        const { w, workId } = await workOf(until);
        print(
          await retrying(
            "cancelling the Work",
            () => client.work.cancel(w.id, workId, v.reason),
            until
          )
        );
        return exitCodes.ok;
      }
      case "work list": {
        const until = now() + timeoutMs("2m");
        const limit = count("limit");
        const w = await workspaceOf(until);
        print(
          await retrying(
            "listing Work",
            () => client.work.list(w.id, {
              ...v.scope === void 0 ? {} : { scopeId: v.scope },
              ...v.state === void 0 ? {} : { state: v.state },
              ...v.kind === void 0 ? {} : { kind: v.kind },
              ...v.cursor === void 0 ? {} : { cursor: v.cursor },
              ...limit === void 0 ? {} : { limit }
            }),
            until
          )
        );
        return exitCodes.ok;
      }
      case "work get": {
        const until = now() + timeoutMs("2m");
        const { w, workId } = await workOf(until);
        print(
          await retrying(
            "reading the Work",
            () => client.work.get(w.id, workId),
            until
          )
        );
        return exitCodes.ok;
      }
      case "work runs": {
        const until = now() + timeoutMs("2m");
        const { w, workId } = await workOf(until);
        const found = await retrying(
          "reading the Work's runs",
          () => client.work.runs(w.id, workId),
          until
        );
        print({
          workId: found.workId,
          state: found.state,
          runs: found.runs.map((r) => ({
            run: r.attempt,
            id: r.id,
            state: r.state,
            binding: r.binding,
            startedAt: r.startedAt,
            finishedAt: r.finishedAt,
            outcome: r.outcome ? { kind: r.outcome.kind, summary: r.outcome.summary } : null,
            transcripts: transcriptsOf(r).length
          }))
        });
        return exitCodes.ok;
      }
      case "work log": {
        const until = now() + timeoutMs("5m");
        const wanted = count("run");
        const { w, workId } = await workOf(until);
        const { runs } = await retrying(
          "reading the Work's runs",
          () => client.work.runs(w.id, workId),
          until
        );
        const run = wanted === void 0 ? latest(runs) : runs.find((r) => r.attempt === wanted);
        if (run === void 0) {
          throw new Failure(
            exitCodes.notFound,
            runs.length === 0 ? `${workId} hasn't run yet.` : `${workId} has no run ${String(wanted)}: it has ${runs.map((r) => r.attempt).join(", ")}.`
          );
        }
        const name = `Run ${String(run.attempt)}`;
        const going = run.finishedAt === null;
        const transcripts = transcriptsOf(run);
        if (v.json !== true) {
          const { outcome } = run;
          deps.out(
            printable(
              `${name} of ${workId}: ${run.state}${outcome ? ` (${outcome.kind}${outcome.summary === null ? "" : `: ${outcome.summary}`})` : ""}
`
            )
          );
        }
        for (const [i, a] of transcripts.entries()) {
          const text = new TextDecoder().decode(await download(w.id, a, until));
          if (v.json === true) {
            deps.out(text === "" || text.endsWith("\n") ? text : `${text}
`);
            continue;
          }
          if (transcripts.length > 1) {
            deps.out(
              `
--- transcript ${String(i + 1)} of ${String(transcripts.length)} ---
`
            );
          }
          deps.out(`
${renderTranscript(text)}`);
        }
        if (transcripts.length === 0 && !going) {
          throw new Failure(exitCodes.notFound, `${name} kept no transcript.`);
        }
        if (going) {
          deps.log(
            `${name} is ${run.state}: a turn's transcript is kept when the turn ends.
`
          );
        }
        return exitCodes.ok;
      }
      default:
        throw new Failure(
          exitCodes.usage,
          `No such command: ${command}.

${usage}`
        );
    }
  } catch (err) {
    deps.log(`oc-cloud: ${describe(err)}
`);
    if (usingLogin && err instanceof CloudApiError && err.status === 401) {
      deps.log("Run `oc-cloud login` to log in again.\n");
    }
    return exitFor(err);
  }
};

// src/store.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile
} from "node:fs/promises";
import path2 from "node:path";
var credentialsFile = (env, home) => {
  const xdg = env.XDG_CONFIG_HOME;
  const base = xdg !== void 0 && path2.isAbsolute(xdg) ? xdg : path2.join(home, ".config");
  return path2.join(base, "oc-cloud", "credentials.json");
};
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isCredential = (v) => isObject(v) && ["id", "token", "name", "expiresAt"].every((k) => typeof v[k] === "string");
var createCredentialStore = (file) => {
  const read = async () => {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return {};
      throw new Failure(
        exitCodes.usage,
        `Couldn't read ${file}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = void 0;
    }
    if (!isObject(parsed) || !isObject(parsed.credentials)) {
      throw new Failure(
        exitCodes.usage,
        `${file} is damaged. Delete it and run \`oc-cloud login\` again.`
      );
    }
    return parsed.credentials;
  };
  const write = async (credentials) => {
    const dir = path2.dirname(file);
    await mkdir(dir, { recursive: true, mode: 448 });
    await chmod(dir, 448);
    const next = `${file}.${randomUUID2()}`;
    try {
      await writeFile(next, `${JSON.stringify({ credentials }, null, 2)}
`, {
        mode: 384,
        flag: "wx"
      });
      await rename(next, file);
    } catch (err) {
      await rm(next, { force: true });
      throw err;
    }
  };
  return {
    file,
    get: async (apiUrl) => {
      const found = (await read())[apiUrl];
      return isCredential(found) ? found : void 0;
    },
    set: async (apiUrl, credential) => {
      await write({ ...await read(), [apiUrl]: credential });
    },
    remove: async (apiUrl) => {
      const { [apiUrl]: _gone, ...rest } = await read();
      if (Object.keys(rest).length === 0) await rm(file, { force: true });
      else await write(rest);
    }
  };
};

// src/bin/oc-cloud.ts
var openBrowser = (url) => {
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
};
var ask = async (question, signal) => {
  const lines = createInterface({
    input: process.stdin,
    output: process.stderr
  });
  try {
    return await lines.question(question, { signal });
  } finally {
    lines.close();
  }
};
process.stdout.on("error", (err) => {
  if (err.code !== "EPIPE") throw err;
  process.exit();
});
var code = await runCli(process.argv.slice(2), {
  env: process.env,
  out: (text) => process.stdout.write(text),
  log: (text) => process.stderr.write(text),
  readFile: (file) => readFile2(file, "utf8"),
  writeFile: (file, data) => writeFile2(file, data, { mode: 384 }),
  appendFile: (file, data) => appendFile(file, data),
  mkdir: async (dir) => {
    await mkdir2(dir, { recursive: true });
  },
  login: {
    store: createCredentialStore(credentialsFile(process.env, homedir())),
    openBrowser,
    ask,
    hostname: hostname()
  },
  ...false ? {} : { version: "0.4.0" }
});
process.exitCode = code;
