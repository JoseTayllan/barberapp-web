type GatewayContext = { params: Promise<{ path: string[] }> };

function gatewayError(status: number, mensagem: string) {
  return Response.json({ mensagem }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function forwardToApi(request: Request, { params }: GatewayContext) {
  const { path } = await params;
  // Next entrega segmentos decodificados. Bloqueie separadores, escapes e
  // segmentos que o parser de URL poderia normalizar para fora de /api.
  if (path[0] !== "api" || path.slice(1).some((segment) =>
    !segment || /[^A-Za-z0-9._~-]/.test(segment) || segment === "." || segment === ".."
  )) {
    return gatewayError(404, "Rota não encontrada.");
  }

  const apiKey = process.env.BARBERAPP_API_KEY?.trim();
  let baseUrl: URL;
  try {
    baseUrl = new URL(process.env.BARBERAPP_API_BASE_URL ?? "");
  } catch {
    return gatewayError(503, "Serviço temporariamente indisponível.");
  }

  if (!apiKey || !["http:", "https:"].includes(baseUrl.protocol)
    || baseUrl.username || baseUrl.password || baseUrl.pathname !== "/"
    || baseUrl.search || baseUrl.hash) {
    return gatewayError(503, "Serviço temporariamente indisponível.");
  }

  const target = new URL(baseUrl.origin);
  target.pathname = `/${path.join("/")}`;
  target.search = new URL(request.url).search;

  try {
    const headers = new Headers({ "X-API-Key": apiKey });
    for (const name of ["Accept", "Authorization", "Content-Type"]) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }

    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.body ? await request.arrayBuffer() : undefined,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const contentType = upstream.headers.get("Content-Type");
    if (contentType) responseHeaders.set("Content-Type", contentType);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return gatewayError(502, "Não foi possível comunicar com a API.");
  }
}

export { forwardToApi as GET, forwardToApi as POST, forwardToApi as PUT, forwardToApi as PATCH };
