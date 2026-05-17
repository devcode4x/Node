/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { 
  Folder, 
  FileCode, 
  Terminal as TerminalIcon, 
  Play, 
  Square, 
  Plus, 
  Trash2, 
  Search, 
  Settings, 
  Github, 
  Cpu, 
  Save, 
  MessageSquare,
  FileJson,
  X,
  ChevronRight,
  ChevronDown,
  Download,
  Menu,
  Check,
  Type
} from "lucide-react";
import Editor from "@monaco-editor/react";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import "xterm/css/xterm.css";
import { motion, AnimatePresence } from "motion/react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Types
interface FileEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: FileEntry[];
}

export default function App() {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isTerminalOpen, setIsTerminalOpen] = useState(true);
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiChat, setAiChat] = useState<{ role: "user" | "bot", text: string }[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [prettierConfig, setPrettierConfig] = useState({
    semi: true,
    singleQuote: false,
    tabWidth: 2,
    useTabs: false,
  });

  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<Terminal | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Initialize Terminal
  useEffect(() => {
    if (terminalRef.current && !xtermRef.current) {
      const term = new Terminal({
        theme: {
          background: "#0D1117",
          foreground: "#C9D1D9",
          cursor: "#58A6FF",
          selectionBackground: "#21262D",
          black: "#30363D",
          red: "#F85149",
          green: "#3FB950",
          yellow: "#D29922",
          blue: "#58A6FF",
          magenta: "#BC8CFF",
          cyan: "#39C5CF",
          white: "#E6EDF3",
        },
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 14,
        cursorBlink: true,
      });
      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(terminalRef.current);
      fitAddon.fit();
      xtermRef.current = term;

      // Handle terminal resize
      const resizeObserver = new ResizeObserver(() => fitAddon.fit());
      resizeObserver.observe(terminalRef.current);

      // Connect WebSocket
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/terminal`);
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "output") {
          term.write(msg.data);
        }
      };
      wsRef.current = ws;

      term.writeln("\x1b[1;35mNodeDroid Terminal Ready\x1b[0m");
      term.writeln("Use the Run button to execute your code.\r\n");

      return () => {
        ws.close();
        term.dispose();
      };
    }
  }, []);

  // Fetch Files
  const fetchFiles = async () => {
    const res = await fetch("/api/files");
    const data = await res.json();
    setFiles(data);
  };

  useEffect(() => {
    fetchFiles();
  }, []);

  // File Operations
  const openFile = async (path: string) => {
    const res = await fetch("/api/files/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePath: path }),
    });
    const data = await res.json();
    setActiveFile(path);
    setFileContent(data.content);
    setHasUnsavedChanges(false);
  };

  const saveFile = async () => {
    if (!activeFile) return;
    await fetch("/api/files/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePath: activeFile, content: fileContent }),
    });
    setHasUnsavedChanges(false);
  };

  const runCode = () => {
    if (!activeFile || !wsRef.current) return;
    saveFile();
    setIsRunning(true);
    wsRef.current.send(JSON.stringify({ 
      type: "run", 
      command: "node", 
      args: [activeFile] 
    }));
  };

  const stopCode = () => {
    if (!wsRef.current) return;
    wsRef.current.send(JSON.stringify({ type: "stop" }));
    setIsRunning(false);
  };

  const deleteFile = async (path: string) => {
    if (!confirm(`Delete ${path}?`)) return;
    await fetch("/api/files/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePath: path }),
    });
    if (activeFile === path) {
      setActiveFile(null);
      setFileContent("");
    }
    fetchFiles();
  };

  const createNewFile = async () => {
    const name = prompt("File name (e.g. index.js):");
    if (!name) return;
    await fetch("/api/files/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePath: name, content: "// Start coding here" }),
    });
    fetchFiles();
    openFile(name);
  };

  const formatCode = async () => {
    if (!activeFile) return;
    try {
      const res = await fetch("/api/format", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: fileContent, options: prettierConfig }),
      });
      const data = await res.json();
      if (data.formatted) {
        setFileContent(data.formatted);
        setHasUnsavedChanges(true);
      }
    } catch (err) {
      console.error("Formatting failed", err);
    }
  };

  const handleAIChat = async () => {
    if (!aiInput.trim()) return;
    const userMsg = aiInput;
    setAiInput("");
    setAiChat(prev => [...prev, { role: "user", text: userMsg }]);
    
    const res = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: userMsg, context: fileContent }),
    });
    const data = await res.json();
    setAiChat(prev => [...prev, { role: "bot", text: data.reply }]);
  };

  return (
    <div className="h-screen w-screen bg-[#0D1117] text-[#C9D1D9] flex flex-col overflow-hidden font-sans select-none">
      {/* Top Navigation */}
      <header className="h-14 border-b border-[#30363D] flex items-center justify-between px-4 bg-gradient-to-r from-[#0D1117] via-[#161B22] to-[#0D1117] relative z-50">
        <div className="flex items-center gap-4">
          <Menu 
            className="w-6 h-6 cursor-pointer lg:hidden" 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)} 
          />
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-gradient-to-br from-purple-500 to-blue-600 shadow-lg shadow-purple-500/20">
              <Cpu className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold tracking-tighter bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
              NodeDroid
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button 
            onClick={saveFile}
            className={cn(
              "px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-2 transition-all",
              hasUnsavedChanges ? "bg-orange-500/20 text-orange-400 border border-orange-500/30" : "bg-[#21262D] text-gray-400"
            )}
          >
            <Save className="w-4 h-4" />
            <span className="hidden sm:inline">Save</span>
          </button>

          <div className="h-6 w-px bg-[#30363D]" />

          <button 
            onClick={isRunning ? stopCode : runCode}
            disabled={!activeFile}
            className={cn(
              "px-5 py-1.5 rounded-full text-sm font-bold flex items-center gap-2 transition-all disabled:opacity-50 shadow-lg",
              isRunning 
                ? "bg-red-500 hover:bg-red-600 text-white shadow-red-500/20" 
                : "bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white shadow-green-500/20"
            )}
          >
            {isRunning ? (
              <><Square className="w-4 h-4 fill-current" /> Stop</>
            ) : (
              <><Play className="w-4 h-4 fill-current" /> Run</>
            )}
          </button>
        </div>

        <div className="flex items-center gap-4">
          <button 
            onClick={formatCode}
            disabled={!activeFile}
            className="p-2 hover:bg-[#21262D] rounded-full text-gray-400 transition-colors disabled:opacity-30"
            title="Format Code"
          >
            <Type className="w-5 h-5" />
          </button>
          <a href="/api/export" target="_blank" className="p-2 hover:bg-[#21262D] rounded-full text-gray-400 transition-colors">
            <Download className="w-5 h-5" />
          </a>
          <Github className="w-5 h-5 text-gray-400 hover:text-white cursor-pointer" />
          <Settings 
            className="w-5 h-5 text-gray-400 hover:text-white cursor-pointer" 
            onClick={() => setIsSettingsOpen(true)}
          />
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar */}
        <AnimatePresence>
          {isSidebarOpen && (
            <motion.aside 
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              className="border-r border-[#30363D] bg-[#161B22]/50 backdrop-blur-xl flex flex-col"
            >
              <div className="p-4 border-b border-[#30363D] flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-widest text-gray-500">Explorer</span>
                <div className="flex gap-1">
                  <button onClick={createNewFile} className="p-1 hover:bg-[#21262D] rounded-md text-gray-400 hover:text-green-400 transition-colors">
                    <Plus className="w-4 h-4" />
                  </button>
                  <button onClick={fetchFiles} className="p-1 hover:bg-[#21262D] rounded-md text-gray-400 transition-colors">
                    <Search className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-2">
                {files.map((file) => (
                  <FileItem 
                    key={file.path} 
                    item={file} 
                    activePath={activeFile} 
                    onOpen={openFile} 
                    onDelete={deleteFile} 
                  />
                ))}
              </div>

              {/* Sidebar Footer Features */}
              <div className="p-4 bg-[#0D1117]/50 border-t border-[#30363D]">
                <div 
                  onClick={() => setIsAIChatOpen(!isAIChatOpen)}
                  className="flex items-center gap-3 p-3 rounded-xl bg-gradient-to-r from-blue-600/10 to-purple-600/10 border border-blue-500/20 cursor-pointer hover:bg-blue-600/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
                >
                  <MessageSquare className="w-5 h-5 text-blue-400" />
                  <div className="flex-1 overflow-hidden">
                    <div className="text-sm font-bold text-white">AI Assistant</div>
                    <div className="text-[10px] text-gray-400 truncate text-nowrap">Ask me to write code</div>
                  </div>
                </div>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Main Editor Area */}
        <main className="flex-1 flex flex-col relative bg-[#0D1117]">
          {/* Tabs */}
          <div className="h-10 bg-[#161B22] border-b border-[#30363D] flex items-center overflow-x-auto">
            {activeFile && (
              <div className="px-4 h-full flex items-center gap-2 bg-[#0D1117] border-r border-[#30363D] min-w-fit">
                <FileCode className="w-4 h-4 text-blue-400" />
                <span className="text-sm">{activeFile}</span>
                {hasUnsavedChanges && <div className="w-2 h-2 rounded-full bg-orange-400" />}
                <X className="w-3 h-3 text-gray-500 hover:text-white cursor-pointer" onClick={() => setActiveFile(null)} />
              </div>
            )}
          </div>

          <div className={cn("flex-1 bg-[#0D1117]", isTerminalOpen ? "pb-[30%]" : "")}>
            {activeFile ? (
              <Editor
                height="100%"
                defaultLanguage="javascript"
                value={fileContent}
                theme="vs-dark"
                onChange={(val) => {
                  setFileContent(val || "");
                  setHasUnsavedChanges(true);
                }}
                options={{
                  fontSize: 15,
                  letterSpacing: 0.5,
                  minimap: { enabled: true },
                  scrollBeyondLastLine: false,
                  smoothScrolling: true,
                  padding: { top: 20 },
                  fontFamily: "'JetBrains Mono', monospace",
                  lineNumbersMinChars: 3,
                  glyphMargin: true,
                  folding: true,
                  lineDecorationsWidth: 10,
                }}
              />
            ) : (
              <div className="h-full flex flex-col items-center justify-center opacity-30 select-none">
                <Cpu className="w-24 h-24 mb-4" />
                <p className="text-xl font-bold tracking-widest uppercase">NodeDroid</p>
                <p className="text-sm">Select a file to start coding</p>
              </div>
            )}
          </div>

          {/* Terminal Panel */}
          <AnimatePresence>
            {isTerminalOpen && (
              <motion.div 
                initial={{ height: 0 }}
                animate={{ height: "30%" }}
                exit={{ height: 0 }}
                className="absolute bottom-0 left-0 right-0 bg-[#0D1117] border-t border-[#30363D] flex flex-col"
              >
                <div className="flex items-center justify-between px-4 py-2 bg-[#161B22]/50 border-b border-[#30363D]">
                  <div className="flex items-center gap-2">
                    <TerminalIcon className="w-4 h-4 text-green-400" />
                    <span className="text-xs font-bold uppercase tracking-widest text-gray-400">Terminal</span>
                  </div>
                  <X className="w-4 h-4 cursor-pointer text-gray-500" onClick={() => setIsTerminalOpen(false)} />
                </div>
                <div ref={terminalRef} className="flex-1 overflow-hidden p-2" />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Terminal Toggle FAB */}
          {!isTerminalOpen && (
            <button 
              onClick={() => setIsTerminalOpen(true)}
              className="absolute bottom-6 right-6 p-4 rounded-full bg-blue-600 text-white shadow-xl shadow-blue-600/30 hover:scale-110 active:scale-95 transition-all z-40"
            >
              <TerminalIcon className="w-6 h-6" />
            </button>
          )}

          {/* AI Assistant Drawer */}
          <AnimatePresence>
            {isAIChatOpen && (
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                className="absolute top-0 right-0 bottom-0 w-80 bg-[#161B22] border-l border-[#30363D] shadow-2xl z-50 flex flex-col"
              >
                <div className="p-4 border-b border-[#30363D] flex items-center justify-between bg-gradient-to-r from-blue-600/10 to-purple-600/10">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-blue-400" />
                    <span className="font-bold">NodeDroid AI</span>
                  </div>
                  <X className="w-5 h-5 cursor-pointer text-gray-500" onClick={() => setIsAIChatOpen(false)} />
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {aiChat.length === 0 && (
                    <div className="text-center py-10 text-gray-500 italic text-sm">
                      How can I help you with your code today?
                    </div>
                  )}
                  {aiChat.map((msg, i) => (
                    <div key={i} className={cn(
                      "p-3 rounded-2xl text-sm max-w-[90%]",
                      msg.role === "user" ? "ml-auto bg-blue-600 text-white" : "mr-auto bg-[#21262D] text-gray-300"
                    )}>
                      {msg.text}
                    </div>
                  ))}
                </div>

                <div className="p-4 border-t border-[#30363D] bg-[#0D1117]">
                  <div className="flex gap-2">
                    <input 
                      value={aiInput}
                      onChange={e => setAiInput(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && handleAIChat()}
                      placeholder="Ask AI..."
                      className="flex-1 bg-[#161B22] border border-[#30363D] rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-blue-500 transition-colors"
                    />
                    <button 
                      onClick={handleAIChat}
                      className="p-2 bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors"
                    >
                      <Plus className="w-5 h-5 rotate-45" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Footer Status Bar */}
      <footer className="h-6 bg-[#21262D] border-t border-[#30363D] px-4 flex items-center justify-between text-[10px] text-gray-500 font-medium">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-green-500" />
            <span>Ready</span>
          </div>
          <div>UTF-8</div>
          <div>JavaScript</div>
        </div>
        <div className="flex items-center gap-4">
          <div>Line 1, Col 1</div>
          <div className="flex items-center gap-1">
            <div className="p-0.5 bg-gray-600 rounded uppercase">Tab Size: 2</div>
          </div>
        </div>
      </footer>

      {/* Glassmorphism backgrounds */}
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-purple-500/10 blur-[120px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-blue-500/10 blur-[120px] pointer-events-none" />

      {/* Settings Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-[#161B22] border border-[#30363D] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl shadow-blue-500/10"
            >
              <div className="p-6 border-b border-[#30363D] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Settings className="w-6 h-6 text-blue-400" />
                  <h2 className="text-xl font-bold">Preferences</h2>
                </div>
                <X 
                  className="w-6 h-6 cursor-pointer text-gray-500 hover:text-white transition-colors" 
                  onClick={() => setIsSettingsOpen(false)} 
                />
              </div>

              <div className="p-6 space-y-6">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-widest text-gray-500 mb-4">Code Formatting (Prettier)</h3>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between bg-[#0D1117] p-3 rounded-xl border border-[#30363D]">
                      <span className="text-sm">Semi-colons</span>
                      <button 
                        onClick={() => setPrettierConfig(prev => ({ ...prev, semi: !prev.semi }))}
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative",
                          prettierConfig.semi ? "bg-blue-600" : "bg-[#21262D]"
                        )}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 rounded-full bg-white transition-all",
                          prettierConfig.semi ? "left-7" : "left-1"
                        )} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between bg-[#0D1117] p-3 rounded-xl border border-[#30363D]">
                      <span className="text-sm">Single Quotes</span>
                      <button 
                        onClick={() => setPrettierConfig(prev => ({ ...prev, singleQuote: !prev.singleQuote }))}
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative",
                          prettierConfig.singleQuote ? "bg-blue-600" : "bg-[#21262D]"
                        )}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 rounded-full bg-white transition-all",
                          prettierConfig.singleQuote ? "left-7" : "left-1"
                        )} />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-[#0D1117] p-3 rounded-xl border border-[#30363D]">
                        <label className="text-[10px] uppercase font-bold text-gray-500 block mb-1">Tab Width</label>
                        <select 
                          value={prettierConfig.tabWidth}
                          onChange={(e) => setPrettierConfig(prev => ({ ...prev, tabWidth: parseInt(e.target.value) }))}
                          className="bg-transparent w-full text-sm outline-none"
                        >
                          <option value={2}>2 Spaces</option>
                          <option value={4}>4 Spaces</option>
                        </select>
                      </div>
                      <div className="bg-[#0D1117] p-3 rounded-xl border border-[#30363D]">
                        <label className="text-[10px] uppercase font-bold text-gray-500 block mb-1">Indentation</label>
                        <select 
                          value={prettierConfig.useTabs ? "tabs" : "spaces"}
                          onChange={(e) => setPrettierConfig(prev => ({ ...prev, useTabs: e.target.value === "tabs" }))}
                          className="bg-transparent w-full text-sm outline-none"
                        >
                          <option value="spaces">Spaces</option>
                          <option value="tabs">Tabs</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-4">
                  <button 
                    onClick={() => setIsSettingsOpen(false)}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 font-bold transition-all"
                  >
                    Close Settings
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface FileItemProps {
  item: FileEntry;
  activePath: string | null;
  onOpen: (p: string) => void;
  onDelete: (p: string) => void;
  key?: React.Key;
}

function FileItem({ item, activePath, onOpen, onDelete }: FileItemProps) {
  const [isOpen, setIsOpen] = useState(false);
  const isActive = activePath === item.path;

  if (item.type === "directory") {
    return (
      <div className="w-full">
        <div 
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-2 px-4 py-1.5 hover:bg-[#21262D]/50 cursor-pointer group transition-colors"
        >
          {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          <Folder className="w-4 h-4 text-blue-400/80" />
          <span className="text-sm font-medium text-gray-400 group-hover:text-gray-200">{item.name}</span>
        </div>
        {isOpen && (
          <div className="pl-4">
            {item.children?.map((child) => (
              <FileItem key={child.path} item={child} activePath={activePath} onOpen={onOpen} onDelete={onDelete} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div 
      onClick={() => onOpen(item.path)}
      className={cn(
        "flex items-center justify-between px-4 py-1.5 cursor-pointer group transition-all border-l-2",
        isActive 
          ? "bg-blue-600/10 border-blue-500 text-white" 
          : "hover:bg-[#21262D]/50 border-transparent text-gray-400 hover:text-gray-200"
      )}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <FileCode className={cn("w-4 h-4 flex-shrink-0", isActive ? "text-blue-400" : "text-gray-500")} />
        <span className="text-sm truncate">{item.name}</span>
      </div>
      <Trash2 
        className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-gray-500 hover:text-red-400 transition-all" 
        onClick={(e) => {
          e.stopPropagation();
          onDelete(item.path);
        }}
      />
    </div>
  );
}

