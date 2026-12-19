import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import process from "node:process";

const apiUrl = "http://127.0.0.1:54321";
const aiFunctionUrl = `${apiUrl}/functions/v1/ai-assistant`;
const waitMs = 1500;
const maxWaitAttempts = 40;

async function isLocalServiceReady(url) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(1500),
    });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function isLocalAiFunctionReady() {
  try {
    const response = await fetch(aiFunctionUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(1500),
    });
    return response.status === 401;
  } catch {
    return false;
  }
}

async function waitForLocalSupabase() {
  for (let attempt = 0; attempt < maxWaitAttempts; attempt += 1) {
    if (await isLocalServiceReady(`${apiUrl}/rest/v1/`)) return true;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  return false;
}

async function waitForLocalAiFunction() {
  for (let attempt = 0; attempt < maxWaitAttempts; attempt += 1) {
    if (await isLocalAiFunctionReady()) return true;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  return false;
}

function isDockerReady() {
  const result = spawnSync("docker", ["info"], { stdio: "ignore" });
  return result.status === 0;
}

function spawnNpx(args) {
  if (process.platform !== "win32") {
    return spawn("npx", args, { stdio: "inherit" });
  }

  return spawn(
    process.env.ComSpec || "cmd.exe",
    ["/d", "/s", "/c", `npx ${args.join(" ")}`],
    { stdio: "inherit" },
  );
}

function startDockerDesktop() {
  if (process.platform !== "win32") return false;

  const candidates = [
    process.env.DOCKER_DESKTOP_EXE,
    process.env.ProgramFiles
      ? `${process.env.ProgramFiles}\\Docker\\Docker\\Docker Desktop.exe`
      : undefined,
    process.env.LOCALAPPDATA
      ? `${process.env.LOCALAPPDATA}\\Programs\\DockerDesktop\\Docker Desktop.exe`
      : undefined,
  ];
  const executable = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!executable) return false;

  spawn(executable, [], { detached: true, stdio: "ignore" }).unref();
  return true;
}

if (await isLocalServiceReady(`${apiUrl}/rest/v1/`)) {
  console.log("Local Supabase is ready.");
} else {
  if (!isDockerReady()) {
    console.log("Starting Docker Desktop...");
    if (!startDockerDesktop()) {
      console.error("Docker Desktop was not found. Start it and retry.");
      process.exit(1);
    }

    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (isDockerReady()) break;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    if (!isDockerReady()) {
      console.error("Docker is not ready. Start Docker Desktop and retry.");
      process.exit(1);
    }
  }

  console.log("Starting local Supabase...");
  const supabase = spawnNpx(["supabase", "start"]);
  await new Promise((resolve) => supabase.once("exit", resolve));

  if (!(await waitForLocalSupabase())) {
    console.error("Local Supabase did not become ready. Run `npx supabase status` for details.");
    process.exit(1);
  }
}

if (await isLocalAiFunctionReady()) {
  console.log("Local AI Edge Function is ready.");
} else {
  console.log("Starting local Supabase Edge Functions...");
  spawnNpx(["supabase", "functions", "serve", "--env-file", "supabase/functions/.env"]);

  if (!(await waitForLocalAiFunction())) {
    console.error("Local AI Edge Function did not become ready.");
    process.exit(1);
  }
}

const vite = spawnNpx(["vite"]);

vite.once("exit", (code) => process.exit(code ?? 0));
