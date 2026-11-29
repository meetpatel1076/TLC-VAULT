import React, { useCallback, useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import {
  Save,
  Copy,
  Check,
  Play,
  ChevronDown,
  X,
  LoaderCircle,
  ExternalLink,
  Pencil,
} from "lucide-react";
import api from "../services/api";
import HoldButton from "./HoldButton";

const ONECOMPILER_ORIGIN = "https://onecompiler.com";

const getOneCompilerLanguage = (language = "") => {
  const normalized = language.toLowerCase().trim();
  const aliases = {
    "c++": "cpp",
    cpp: "cpp",
    c: "c",
    js: "javascript",
    javascript: "javascript",
    ts: "typescript",
    typescript: "typescript",
    py: "python",
    python: "python",
    java: "java",
    html: "html",
    css: "css",
    json: "json",
  };

  return aliases[normalized] || normalized || "javascript";
};


const prepareCodeForOneCompiler = (code, language) => {
  if (language !== "java") return code;

  const mainMethodIndex = code.search(/\bstatic\s+void\s+main\s*\(/);
  if (mainMethodIndex === -1) return code;

  const classMatches = [...code.matchAll(/\b(class)\s+([A-Za-z_$][\w$]*)/g)];
  if (!classMatches.length) return code;

  const mainClass = classMatches.filter((match) => match.index < mainMethodIndex).at(-1);
  if (!mainClass) return code;

  const className = mainClass[2];
  if (className === "Main") return code;

  const classNamePattern = new RegExp(`\\bclass(\\s+)${className}\\b`);
  return code.replace(classNamePattern, `class$1Main`);
};

const LANGUAGE_OPTIONS = [
  { value: "cpp", label: "C++", extension: "cpp" },
  { value: "c", label: "C", extension: "c" },
  { value: "java", label: "Java", extension: "java" },
  { value: "python", label: "Python", extension: "py" },
  { value: "javascript", label: "JavaScript", extension: "js" },
  { value: "typescript", label: "TypeScript", extension: "ts" },
  { value: "html", label: "HTML", extension: "html" },
  { value: "css", label: "CSS", extension: "css" },
  { value: "json", label: "JSON", extension: "json" },
  { value: "go", label: "Go", extension: "go" },
  { value: "rust", label: "Rust", extension: "rs" },
  { value: "php", label: "PHP", extension: "php" },
];

const getExtensionForLanguage = (language) =>
  LANGUAGE_OPTIONS.find((option) => option.value === language)?.extension || "txt";

const SavedCodeEditor = ({ file, onUpdated, onDeleted }) => {
  const [code, setCode] = useState(file.code || "");
  const [fileName, setFileName] = useState(file.name || "main.js");
  const [language, setLanguage] = useState(file.language || "javascript");
  const [editingDetails, setEditingDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [compilerOpen, setCompilerOpen] = useState(false);
  const [compilerLoading, setCompilerLoading] = useState(false);
  const [compilerError, setCompilerError] = useState("");
  const [compilerFile, setCompilerFile] = useState(null);
  const [compilerSession, setCompilerSession] = useState(0);
  const [isMobile, setIsMobile] = useState(false);
  const iframeRef = useRef(null);
  const compilerSectionRef = useRef(null);

  useEffect(() => {
    setCode(file.code || "");
    setFileName(file.name || "main.js");
    setLanguage(file.language || "javascript");
    setEditingDetails(false);
  }, [file._id, file.code, file.name, file.language]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 639px)");
    const updateMobile = () => setIsMobile(mediaQuery.matches);
    updateMobile();
    mediaQuery.addEventListener("change", updateMobile);
    return () => mediaQuery.removeEventListener("change", updateMobile);
  }, []);

  useEffect(() => {
    const handleScroll = () => setCopied(false);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);


  useEffect(() => {
    if (!compilerOpen) return undefined;

    const handleCompilerMessage = (event) => {
      if (
        event.origin !== ONECOMPILER_ORIGIN ||
        event.source !== iframeRef.current?.contentWindow
      ) {
        return;
      }

      const payload = event.data;
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.files)) {
        return;
      }

      const matchingFile =
        payload.files.find((item) => item?.name === compilerFile?.name) ||
        payload.files[0];

      if (typeof matchingFile?.content === "string") {
        setCode(matchingFile.content);
      }
    };

    window.addEventListener("message", handleCompilerMessage);
    return () => window.removeEventListener("message", handleCompilerMessage);
  }, [compilerOpen, compilerFile?.name]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("Failed to copy code:", error);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      if (!fileName.trim()) {
        console.error("File name is required.");
        return;
      }

      const { data } = await api.patch(`/codefiles/${file._id}`, {
        code,
        name: fileName.trim(),
        language,
      });

      const updatedFile = data?.codeFile;
      if (updatedFile) {
        setFileName(updatedFile.name || fileName.trim());
        setLanguage(updatedFile.language || language);
      }
      setEditingDetails(false);
      await onUpdated?.();
    } catch (error) {
      console.error("Failed to update code:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      setDeleting(true);
      await api.delete(`/codefiles/${file._id}`);
      await onDeleted?.();
    } catch (error) {
      console.error("Failed to delete code:", error);
    } finally {
      setDeleting(false);
    }
  };

  const loadCompilerFile = async () => {
    setCompilerOpen(true);
    setCompilerLoading(true);
    setCompilerError("");
    setCompilerFile(null);
    setCompilerSession((session) => session + 1);

    try {
      setCompilerFile({
        name: fileName.trim() || "main.js",
        language: getOneCompilerLanguage(language),
        code: prepareCodeForOneCompiler(
          typeof code === "string" ? code : (file.code || ""),
          getOneCompilerLanguage(language)
        ),
      });
    } catch (error) {
      console.error("Failed to load code for OneCompiler:", error);
      setCompilerError(error.message || "Couldn't load this file. Please try again.");
    } finally {
      setCompilerLoading(false);
    }
  };

  const handleRun = async () => {
    if (compilerOpen) {
      setCompilerOpen(false);
      return;
    }

    await loadCompilerFile();

    setTimeout(() => {
      compilerSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 300);
  };

  const handleCompilerLoad = useCallback(() => {
    const iframeWindow = iframeRef.current?.contentWindow;
    if (!iframeWindow || !compilerFile) return;

    const populateCode = () => {
      if (iframeRef.current?.contentWindow !== iframeWindow) return;

      iframeWindow.postMessage(
        {
          eventType: "populateCode",
          language: compilerFile.language,

          files: [
            {
              name:
                compilerFile.language === "cpp"
                  ? "main.cpp"
                  : compilerFile.language === "c"
                    ? "main.c"
                    : compilerFile.language === "java"
                      ? "Main.java"
                      : compilerFile.language === "python"
                        ? "main.py"
                        : compilerFile.language === "javascript"
                          ? "main.js"
                          : compilerFile.language === "typescript"
                            ? "main.ts"
                            : compilerFile.name,
              content: compilerFile.code,
            },
          ],

        },
        ONECOMPILER_ORIGIN
      );
    };

    populateCode();
    window.setTimeout(populateCode, 400);
    window.setTimeout(populateCode, 1000);
    window.setTimeout(() => {
      if (iframeRef.current?.contentWindow !== iframeWindow) return;
      populateCode();
      window.setTimeout(() => {
        if (iframeRef.current?.contentWindow === iframeWindow) {
          iframeWindow.postMessage({ eventType: "triggerRun" }, ONECOMPILER_ORIGIN);
        }
      }, 500);
    }, 1600);
  }, [compilerFile]);

  const editorHeight = Math.min(
    Math.max(100, code.split("\n").length * 20 + 32),
    520
  );

  const compilerSrc = compilerFile
    ? `https://onecompiler.com/embed/${encodeURIComponent(
      compilerFile.language
    )}?theme=dark&listenToEvents=true&codeChangeEvent=true&hideLanguageSelection=true&hideNew=true&hideTitle=true`
    : "";

  return (
    <div className="overflow-hidden rounded-xl border border-[#30343d] bg-[#111318]">
      <div className="flex min-h-14 flex-col items-stretch gap-2 border-b border-[#30343d] px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
        <div className="flex w-full min-w-0 items-center gap-2 sm:flex-1 sm:gap-3">
          {editingDetails ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`saved-file-name-${file._id}`}>File name</label>
              <input
                id={`saved-file-name-${file._id}`}
                type="text"
                value={fileName}
                onChange={(event) => setFileName(event.target.value)}
                placeholder="main.java"
                maxLength={120}
                className="h-9 min-w-0 flex-1 rounded-lg border border-[#30343d] bg-[#0b0d11] px-3 text-sm text-white outline-none transition focus:border-orange-400/60"
              />
              <label className="sr-only" htmlFor={`saved-file-language-${file._id}`}>Programming language</label>
              <select
                id={`saved-file-language-${file._id}`}
                value={language}
                onChange={(event) => {
                  const nextLanguage = event.target.value;
                  const nextExtension = getExtensionForLanguage(nextLanguage);
                  setLanguage(nextLanguage);
                  setFileName((currentName) => {
                    const trimmedName = currentName.trim();
                    if (!trimmedName) return `main.${nextExtension}`;
                    return /\.[^./\\]+$/.test(trimmedName)
                      ? trimmedName.replace(/\.[^./\\]+$/, `.${nextExtension}`)
                      : `${trimmedName}.${nextExtension}`;
                  });
                }}
                className="h-9 max-w-[145px] rounded-lg border border-[#30343d] bg-[#0b0d11] px-2 text-sm text-white outline-none focus:border-orange-400/60"
              >
                {LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
                {!LANGUAGE_OPTIONS.some((option) => option.value === language) && (
                  <option value={language}>{language}</option>
                )}
              </select>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !fileName.trim()}
                title="Save file name, language, and code"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-orange-500 px-3 text-sm font-medium text-black transition hover:bg-orange-400 disabled:opacity-50"
              >
                <Check size={15} />
                {saving ? "Saving..." : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileName(file.name || "main.js");
                  setLanguage(file.language || "javascript");
                  setEditingDetails(false);
                }}
                disabled={saving}
                title="Cancel file details editing"
                className="inline-flex h-9 items-center justify-center rounded-lg border border-[#30343d] px-2 text-[#9ca3af] transition hover:bg-[#191c22] hover:text-white disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-white">{fileName || file.name}</span>
              <span className="shrink-0 text-xs uppercase text-[#717784]">{language || file.language}</span>
              <button
                type="button"
                onClick={() => setEditingDetails(true)}
                title="Edit file name and language"
                className="rounded-md p-1.5 text-[#717784] transition hover:bg-[#191c22] hover:text-orange-300"
              >
                <Pencil size={14} />
              </button>
            </>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center justify-start gap-1 border-t border-[#30343d]/70 pt-2 sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0">
          <button
            type="button"
            onClick={handleRun}
            disabled={compilerLoading}
            title={compilerOpen ? "Close compiler" : "Run saved code with OneCompiler"}
            className="hidden items-center gap-2 rounded-lg border border-orange-400/30 bg-orange-400/10 px-3 py-1.5 text-sm text-orange-300 transition hover:bg-orange-400/20 disabled:cursor-wait disabled:opacity-60 lg:flex"
          >
            {compilerLoading ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : compilerOpen ? (
              <ChevronDown size={16} />
            ) : (
              <Play size={16} fill="currentColor" />
            )}
            {compilerLoading ? "Loading..." : compilerOpen ? "Hide compiler" : "Run"}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            title="Copy code"
            className="rounded-lg p-2 text-[#9ca3af] transition hover:bg-[#191c22] hover:text-white"
          >
            {copied ? <Check size={18} /> : <Copy size={18} />}
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-[#9ca3af] transition hover:bg-[#191c22] hover:text-white disabled:opacity-50"
          >
            <Save size={16} />
            {saving ? "Updating..." : "Update"}
          </button>

          <HoldButton
            onHold={handleDelete}
            disabled={deleting}
            holdTime={1500}
            backgroundColor="#191c22"
            fillColor="#FF0000"
            textColor="#9ca3af"
            fillTextColor="#ffffff"
            size="sm"
          >
            Delete
          </HoldButton>
        </div>
      </div>

      <Editor
        height={`${editorHeight}px`}
        language={language}
        theme="vs-dark"
        value={code}
        onChange={(value) => setCode(value || "")}
        options={{
          minimap: { enabled: false },
          fontSize: 14,
          padding: { top: 16, bottom: 16 },
          smoothScrolling: true,
          cursorSmoothCaretAnimation: "on",
          scrollBeyondLastLine: false,
        }}
      />

      {compilerOpen && (
        <section
          ref={compilerSectionRef}
          className="border-t border-[#30343d] bg-black"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242832] px-4 py-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-white">
               
              </div>
              <p className="mt-1 text-lg text-white">
                Made changes? Click Update above the editor to save them.
              </p>
            </div>

            <div className="flex items-center gap-3">
             
              <button
                type="button"
                onClick={() => setCompilerOpen(false)}
                title="Close compiler"
                className="rounded-md p-1.5 text-[#9ca3af] transition hover:bg-[#191c22] hover:text-white"
              >
                <X size={32} />
              </button>
            </div>
          </div>

          {compilerLoading && (
            <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-[#9ca3af]">
              <LoaderCircle size={18} className="animate-spin" />
              Loading saved code from your backend...
            </div>
          )}

          {!compilerLoading && compilerError && (
            <div className="m-4 rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-300">
              <p>{compilerError}</p>
              <button
                type="button"
                onClick={loadCompilerFile}
                className="mt-3 rounded-md border border-red-500/30 px-3 py-1.5 text-xs transition hover:bg-red-500/10"
              >
                Try again
              </button>
            </div>
          )}

          {!compilerLoading && !compilerError && compilerFile && (
            <div className="p-2 sm:p-3">
              <iframe
                key={`${file._id}-${compilerSession}`}
                ref={iframeRef}
                title={`OneCompiler for ${compilerFile.name}`}
                src={compilerSrc}
                onLoad={handleCompilerLoad}
                className="block h-[560px] w-full rounded-lg border border-[#242832] bg-[#111318] sm:h-[620px]"
                allow="clipboard-read; clipboard-write"
                loading="eager"
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default SavedCodeEditor;
