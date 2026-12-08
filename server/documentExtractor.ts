import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const EXTRACT_TIMEOUT_MS = 8_000;
const EXTRACT_MAX_BUFFER = 8 * 1024 * 1024; // 8 MB stdout cap

const PLAIN_TEXT_EXTS = new Set([
  '.md',
  '.txt',
  '.ics',
  '.eml',
  '.csv',
  '.json',
  '.log',
  '.yaml',
  '.yml',
  '.bib',
]);

const TEXTUTIL_EXTS = new Set(['.docx', '.doc', '.rtf', '.odt', '.html', '.htm']);

const PYTHON_OFFICE_SCRIPT = `
import sys, zipfile, xml.etree.ElementTree as ET, re

path = sys.argv[1]
ext = sys.argv[2].lower()

def clean(s):
    return re.sub(r'\\s+', ' ', s).strip()

with zipfile.ZipFile(path, 'r') as zf:
    names = zf.namelist()
    chunks = []
    if ext == '.pptx':
        slides = sorted(
            [n for n in names if re.match(r'^ppt/slides/slide\\d+\\.xml$', n)],
            key=lambda n: int(re.search(r'slide(\\d+)\\.xml$', n).group(1))
        )
        for idx, name in enumerate(slides, 1):
            root = ET.fromstring(zf.read(name))
            texts = [el.text for el in root.iter() if el.tag.endswith('}t') and el.text]
            body = clean(' '.join(texts))
            if body:
                chunks.append(f"Slide {idx}: {body}")
    elif ext == '.docx':
        if 'word/document.xml' in names:
            root = ET.fromstring(zf.read('word/document.xml'))
            for p in root.iter():
                if p.tag.endswith('}p'):
                    texts = [el.text for el in p.iter() if el.tag.endswith('}t') and el.text]
                    line = clean(''.join(texts))
                    if line:
                        chunks.append(line)
    print('\\n'.join(chunks))
`;

function runExec(
  cmd: string,
  args: string[],
  envExtra?: Record<string, string>
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        timeout: EXTRACT_TIMEOUT_MS,
        maxBuffer: EXTRACT_MAX_BUFFER,
        env: {
          ...process.env,
          PATH: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', process.env.PATH ?? '']
            .filter(Boolean)
            .join(':'),
          ...envExtra,
        },
      },
      (err, stdout) => {
        if (err) reject(err);
        else resolve(typeof stdout === 'string' ? stdout : String(stdout));
      }
    );
  });
}

function normalizeExtractedText(raw: string, maxChars: number): string | undefined {
  const cleaned = raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxChars);
}

/**
 * Strips LaTeX comments, preamble boilerplate, and formatting macros while
 * keeping section titles, prose, and citations readable for Relate + Ollama.
 */
export function cleanLatexText(raw: string): string {
  let body = raw;
  const beginDoc = body.indexOf('\\begin{document}');
  if (beginDoc >= 0) {
    body = body.slice(beginDoc + '\\begin{document}'.length);
  }
  const endDoc = body.indexOf('\\end{document}');
  if (endDoc >= 0) {
    body = body.slice(0, endDoc);
  }

  return body
    // Remove unescaped % comments
    .replace(/(^|[^\\])%.*$/gm, '$1')
    // Turn sectioning commands into clear headings
    .replace(/\\(?:sub)*section\*?\{([^}]+)\}/g, '\n## $1\n')
    .replace(/\\chapter\*?\{([^}]+)\}/g, '\n# $1\n')
    .replace(/\\title\{([^}]+)\}/g, '# $1\n')
    // Unwrap common inline formatting macros
    .replace(/\\(?:textbf|textit|emph|underline|texttt|text|cite[a-z]*|ref)\*?(?:\[[^\]]*\])?\{([^}]+)\}/g, '$1')
    // Strip begin/end environment markers
    .replace(/\\(?:begin|end)\{[^}]+\}(?:\[[^\]]*\])?/g, '\n')
    // Strip remaining bare commands
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]{2,}/g, ' ');
}

/**
 * Extracts readable UTF-8 text from local files on disk:
 * .pdf (pdftotext), .docx/.doc/.rtf/.odt (macOS textutil / Python zipfile),
 * .pptx (Python zipfile slide XML), .tex (LaTeX cleaner), and plain text formats.
 */
export async function extractTextFromFilePath(
  filePath: string,
  maxChars = 40_000
): Promise<string | undefined> {
  const ext = extname(filePath).toLowerCase();

  try {
    if (ext === '.tex') {
      const raw = await readFile(filePath, 'utf8');
      return normalizeExtractedText(cleanLatexText(raw), maxChars);
    }

    if (PLAIN_TEXT_EXTS.has(ext)) {
      const raw = await readFile(filePath, 'utf8');
      return normalizeExtractedText(raw, maxChars);
    }

    if (ext === '.pdf') {
      const out = await runExec('pdftotext', ['-layout', '-nopgbrk', filePath, '-']);
      return normalizeExtractedText(out, maxChars);
    }

    if (ext === '.pptx') {
      const out = await runExec('python3', ['-c', PYTHON_OFFICE_SCRIPT, filePath, '.pptx']);
      return normalizeExtractedText(out, maxChars);
    }

    if (TEXTUTIL_EXTS.has(ext)) {
      if (process.platform === 'darwin') {
        try {
          const out = await runExec('/usr/bin/textutil', ['-convert', 'txt', '-stdout', filePath]);
          const normalized = normalizeExtractedText(out, maxChars);
          if (normalized) return normalized;
        } catch {
          // Fall through to Python docx fallback if applicable
        }
      }
      if (ext === '.docx') {
        const out = await runExec('python3', ['-c', PYTHON_OFFICE_SCRIPT, filePath, '.docx']);
        return normalizeExtractedText(out, maxChars);
      }
    }
  } catch (error) {
    console.warn(
      `Document text extraction skipped for ${filePath}:`,
      error instanceof Error ? error.message : String(error)
    );
  }

  return undefined;
}

/**
 * Extracts text from an uploaded browser file payload (either already-provided
 * textContent or binary base64Content for .pdf/.docx/.pptx/.rtf/.tex).
 */
export async function extractTextFromUploadedFile(
  file?: {
    name: string;
    textContent?: string;
    base64Content?: string;
  },
  maxChars = 40_000
): Promise<string | undefined> {
  if (!file) return undefined;
  const ext = extname(file.name).toLowerCase();

  if (file.textContent && file.textContent.trim()) {
    return normalizeExtractedText(
      ext === '.tex' ? cleanLatexText(file.textContent) : file.textContent,
      maxChars
    );
  }

  if (!file.base64Content) return undefined;

  const isSupportedBinary =
    ext === '.pdf' || ext === '.pptx' || TEXTUTIL_EXTS.has(ext) || ext === '.tex' || PLAIN_TEXT_EXTS.has(ext);
  if (!isSupportedBinary) return undefined;

  const tempPath = join(tmpdir(), `ambient-extract-${randomUUID()}${ext}`);
  try {
    const buf = Buffer.from(file.base64Content, 'base64');
    await writeFile(tempPath, buf);
    return await extractTextFromFilePath(tempPath, maxChars);
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}
