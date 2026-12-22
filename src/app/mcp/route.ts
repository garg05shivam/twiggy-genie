import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextRequest, NextResponse } from "next/server";
import { authenticateMcpBearer } from "@/lib/auth";
import { createTwiggyMcpServer } from "@/mcp/server";

export const maxDuration = 60;

async function handleMcpRequest(request: NextRequest) {
  const user = await authenticateMcpBearer(request.headers.get("authorization"));
  if (!user) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED",
        message: "Missing or invalid Bearer token.",
      },
      { status: 401 }
    );
  }

  const server = createTwiggyMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  return transport.handleRequest(request);
}

export async function GET() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed in stateless mode." },
      id: null,
    },
    { status: 405 }
  );
}

export const POST = handleMcpRequest;
export const DELETE = handleMcpRequest;
