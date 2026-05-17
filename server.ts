import express from "express";
import path from "path";
import fs from "fs/promises";
import { existsSync, createReadStream, createWriteStream } from "fs";
import { exec, spawn } from "child_process";
import { createServer as createViteServer } from "vite";
import { WebSocketServer } from "ws";
import archiver from "archiver";
import unzipper from "unzipper";
import { GoogleGenAI } from "@google/genai";
import prettier from "prettier";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;
const WORKSPACE_DIR = path.join(process.cwd(), "workspace");

// Ensure workspace directory exists
async function ensureWorkspace() {
  if (!existsSync(WORKSPACE_DIR)) {
    await fs.mkdir(WORKSPACE_DIR, { recursive: true });
    // Create a default app.js
    await fs.writeFile(
      path.join(WORKSPACE_DIR, "app.js"),
      'console.log("Hello from NodeDroid!");\n\n// Create an express server?\n// const express = require("express");\n// const app = express();\n// app.get("/", (req, res) => res.send("Hello World"));\n// app.listen(8080, () => console.log("Server running on port 8080"));'
    );
  }
}

app.use(express.json());

// API Routes
app.get("/api/files", async (req, res) => {
  try {
    const listFiles = async (dir: string): Promise<any[]> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const files = await Promise.all(
        entries.map(async (entry) => {
          const fullPath = path.join(dir, entry.name);
          const relativePath = path.relative(WORKSPACE_DIR, fullPath);
          if (entry.isDirectory()) {
            return {
              name: entry.name,
              path: relativePath,
              type: "directory",
              children: await listFiles(fullPath),
            };
          }
          return {
            name: entry.name,
            path: relativePath,
            type: "file",
          };
        })
      );
      return files;
    };
    const files = await listFiles(WORKSPACE_DIR);
    res.json(files);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/files/read", async (req, res) => {
  const { filePath } = req.body;
  try {
    const content = await fs.readFile(path.join(WORKSPACE_DIR, filePath), "utf-8");
    res.json({ content });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/files/write", async (req, res) => {
  const { filePath, content } = req.body;
  try {
    const fullPath = path.join(WORKSPACE_DIR, filePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/files/delete", async (req, res) => {
  const { filePath } = req.body;
  try {
    const fullPath = path.join(WORKSPACE_DIR, filePath);
    const stats = await fs.stat(fullPath);
    if (stats.isDirectory()) {
      await fs.rm(fullPath, { recursive: true });
    } else {
      await fs.unlink(fullPath);
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/files/mkdir", async (req, res) => {
  const { dirPath } = req.body;
  try {
    await fs.mkdir(path.join(WORKSPACE_DIR, dirPath), { recursive: true });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/export", (req, res) => {
  const archive = archiver("zip", { zlib: { level: 9 } });
  res.attachment("project.zip");
  archive.pipe(res);
  archive.directory(WORKSPACE_DIR, false);
  archive.finalize();
});

// AI Assistant
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
});

app.post("/api/ai/chat", async (req, res) => {
  const { message, context } = req.body;
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `User is working in a Node.js IDE. Current file context: \n\n${context}\n\nUser Question: ${message}`,
      config: {
        systemInstruction: "You are an AI coding assistant for NodeDroid. Help the user write, debug, and understand Node.js code."
      }
    });
    res.json({ reply: response.text });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/format", async (req, res) => {
  const { code, options } = req.body;
  try {
    const formatted = await prettier.format(code, {
      parser: "babel",
      ...options
    });
    res.json({ formatted });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

async function startServer() {
  await ensureWorkspace();

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const wss = new WebSocketServer({ server, path: "/terminal" });

  wss.on("connection", (ws) => {
    console.log("Terminal connection established");
    
    let activeProcess: any = null;

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      
      if (msg.type === "run") {
        const { command, args } = msg;
        
        // Safety: only allow node or npm
        if (!["node", "npm"].includes(command)) {
          ws.send(JSON.stringify({ type: "output", data: "Error: Only 'node' and 'npm' commands are allowed for security.\r\n" }));
          return;
        }

        if (activeProcess) {
          activeProcess.kill();
        }

        ws.send(JSON.stringify({ type: "output", data: `\x1b[1;32m> Executing: ${command} ${args.join(" ")}\x1b[0m\r\n` }));

        activeProcess = spawn(command, args, {
          cwd: WORKSPACE_DIR,
          shell: true,
          env: { ...process.env, NODE_ENV: "development" }
        });

        activeProcess.stdout.on("data", (data: any) => {
          ws.send(JSON.stringify({ type: "output", data: data.toString().replace(/\n/g, "\r\n") }));
        });

        activeProcess.stderr.on("data", (data: any) => {
          ws.send(JSON.stringify({ type: "output", data: `\x1b[1;31m${data.toString().replace(/\n/g, "\r\n")}\x1b[0m` }));
        });

        activeProcess.on("close", (code: number) => {
          ws.send(JSON.stringify({ type: "output", data: `\r\n\x1b[1;34mProcess finished with exit code ${code}\x1b[0m\r\n` }));
          activeProcess = null;
        });
      }

      if (msg.type === "stop") {
        if (activeProcess) {
          activeProcess.kill("SIGINT");
          ws.send(JSON.stringify({ type: "output", data: "\r\n\x1b[1;31mProcess terminated by user.\x1b[0m\r\n" }));
        }
      }
    });

    ws.on("close", () => {
      if (activeProcess) activeProcess.kill();
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }
}

startServer();
