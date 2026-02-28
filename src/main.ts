import { invoke } from "@tauri-apps/api/core";
import "./styles.css";
// sssss
interface GitBranch {
  name: string;
  is_head: boolean;
}

interface GitCommit {
  id: string;
  message: string;
  author: string;
  email: string;
  time: number;
  summary: string;
}

interface CommitDiff {
  source_commits: GitCommit[];
  missing_commits: GitCommit[];
}

declare global {
  interface Window {
    cachedSourceBranch?: string;
    cachedTargetBranch?: string;
  }
}

let repoPath: string = "";
let missingCommits: GitCommit[] = [];
let isTauriReady = false;
let selectedAuthors: string[] = [];

async function checkTauriReady() {
  if (typeof window !== 'undefined' && (window as any).__TAURI__) {
    isTauriReady = true;
    return true;
  }
  return false;
}

function log(message: string, type: "info" | "success" | "error" | "warning" = "info") {
  const logOutput = document.getElementById("log-output") as HTMLElement;
  const timestamp = new Date().toLocaleTimeString();
  const logEntry = document.createElement("p");
  logEntry.className = `log-entry log-${type}`;
  logEntry.textContent = `[${timestamp}] ${message}`;
  logOutput.appendChild(logEntry);
  logOutput.scrollTop = logOutput.scrollHeight;
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return date.toLocaleString();
}

function formatCommitId(id: string): string {
  return id.substring(0, 7);
}

async function openRepository() {
  const repoPathInput = document.getElementById("repo-path") as HTMLInputElement;
  const path = repoPathInput.value.trim();

  if (!path) {
    log("请输入仓库路径", "error");
    return;
  }

  if (!isTauriReady) {
    log("Tauri 环境未就绪，请确保应用在 Tauri 环境中运行", "error");
    return;
  }

  try {
    await invoke("open_repository", { path });
    repoPath = path;
    localStorage.setItem("repoPath", path);
    log("仓库打开成功", "success");
    await loadBranches();
  } catch (error) {
    log(`打开仓库失败: ${error}`, "error");
  }
}

async function loadBranches() {
  try {
    const branches = await invoke<GitBranch[]>("get_branches", { path: repoPath });
    const sourceBranch = document.getElementById("source-branch") as HTMLSelectElement;
    const targetBranch = document.getElementById("target-branch") as HTMLSelectElement;

    sourceBranch.innerHTML = '<option value="">请选择源分支</option>';
    targetBranch.innerHTML = '<option value="">请选择目标分支</option>';

    branches.forEach((branch) => {
      const sourceOption = document.createElement("option");
      sourceOption.value = branch.name;
      sourceOption.textContent = branch.name + (branch.is_head ? " (当前)" : "");
      sourceBranch.appendChild(sourceOption);

      const targetOption = document.createElement("option");
      targetOption.value = branch.name;
      targetOption.textContent = branch.name + (branch.is_head ? " (当前)" : "");
      targetBranch.appendChild(targetOption);
    });

    sourceBranch.disabled = false;
    targetBranch.disabled = false;
    
    const compareBtn = document.getElementById("compare-btn") as HTMLButtonElement;
    compareBtn.disabled = true;
    
    if (window.cachedSourceBranch) {
      sourceBranch.value = window.cachedSourceBranch;
    }
    
    if (window.cachedTargetBranch) {
      targetBranch.value = window.cachedTargetBranch;
    }
    
    sourceBranch.addEventListener("change", () => {
      compareBtn.disabled = !sourceBranch.value || !targetBranch.value;
      localStorage.setItem("sourceBranch", sourceBranch.value);
    });
    
    targetBranch.addEventListener("change", () => {
      compareBtn.disabled = !sourceBranch.value || !targetBranch.value;
      localStorage.setItem("targetBranch", targetBranch.value);
    });
    
    log(`已加载 ${branches.length} 个分支`, "info");
  } catch (error) {
    log(`加载分支失败: ${error}`, "error");
  }
}

async function compareBranches() {
  const sourceBranch = document.getElementById("source-branch") as HTMLSelectElement;
  const targetBranch = document.getElementById("target-branch") as HTMLSelectElement;
  const startTime = document.getElementById("start-time") as HTMLInputElement;
  const endTime = document.getElementById("end-time") as HTMLInputElement;

  if (!sourceBranch.value || !targetBranch.value) {
    log("请同时选择源分支和目标分支", "error");
    return;
  }

  if (sourceBranch.value === targetBranch.value) {
    log("源分支和目标分支不能相同", "error");
    return;
  }

  let startTimestamp: number | undefined;
  let endTimestamp: number | undefined;

  if (startTime.value) {
    startTimestamp = Math.floor(new Date(startTime.value).getTime() / 1000);
  }

  if (endTime.value) {
    endTimestamp = Math.floor(new Date(endTime.value).getTime() / 1000);
  }

  try {
    const diff = await invoke<CommitDiff>("compare_branches", {
      path: repoPath,
      sourceBranch: sourceBranch.value,
      targetBranch: targetBranch.value,
      authorFilter: selectedAuthors.length > 0 ? selectedAuthors.join(",") : undefined,
      startTime: startTimestamp,
      endTime: endTimestamp,
    });

    missingCommits = diff.missing_commits;
    displayCommits(missingCommits);

    const selectAll = document.getElementById("select-all") as HTMLInputElement;
    const syncBtn = document.getElementById("sync-btn") as HTMLButtonElement;

    selectAll.disabled = missingCommits.length === 0;
    syncBtn.disabled = missingCommits.length === 0;

    log(
      `在 ${sourceBranch.value} 中找到 ${missingCommits.length} 个未同步到 ${targetBranch.value} 的提交`,
      missingCommits.length > 0 ? "info" : "success"
    );
  } catch (error) {
    log(`对比分支失败: ${error}`, "error");
  }
}

function displayCommits(commits: GitCommit[]) {
  const commitsList = document.getElementById("commits-list") as HTMLElement;

  if (commits.length === 0) {
    commitsList.innerHTML = '<p class="empty-state">暂无提交显示</p>';
    return;
  }

  commitsList.innerHTML = "";

  commits.forEach((commit) => {
    const commitItem = document.createElement("div");
    commitItem.className = "commit-item";
    commitItem.innerHTML = `
      <input type="checkbox" class="commit-checkbox" value="${commit.id}" />
      <div class="commit-content">
        <div class="commit-header">
          <span class="commit-id">${formatCommitId(commit.id)}</span>
        </div>
        <div class="commit-message">${commit.summary}</div>
        <div class="commit-meta">
          <span class="commit-author">👤 ${commit.author}</span>
          <span class="commit-time">🕒 ${formatDate(commit.time)}</span>
        </div>
      </div>
    `;
    commitsList.appendChild(commitItem);
  });
}

async function syncSelectedCommits() {
  const targetBranch = document.getElementById("target-branch") as HTMLSelectElement;
  const checkboxes = document.querySelectorAll(".commit-checkbox:checked");
  const commitIds = Array.from(checkboxes).map((cb) => (cb as HTMLInputElement).value);

  if (commitIds.length === 0) {
    log("请至少选择一个提交进行同步", "error");
    return;
  }

  if (!targetBranch.value) {
    log("请选择目标分支", "error");
    return;
  }

  try {
    log(`正在同步 ${commitIds.length} 个提交到 ${targetBranch.value}...`, "info");
    const result = await invoke<string>("cherry_pick_commits", {
      path: repoPath,
      targetBranch: targetBranch.value,
      commitIds,
    });
    log(result, "success");

    await compareBranches();
  } catch (error) {
    log(`同步提交失败: ${error}`, "error");
  }
}

function toggleSelectAll() {
  const selectAll = document.getElementById("select-all") as HTMLInputElement;
  const checkboxes = document.querySelectorAll(".commit-checkbox");

  checkboxes.forEach((checkbox) => {
    (checkbox as HTMLInputElement).checked = selectAll.checked;
  });
}

function swapBranches() {
  const sourceBranch = document.getElementById("source-branch") as HTMLSelectElement;
  const targetBranch = document.getElementById("target-branch") as HTMLSelectElement;
  
  const temp = sourceBranch.value;
  sourceBranch.value = targetBranch.value;
  targetBranch.value = temp;
  
  sourceBranch.dispatchEvent(new Event("change"));
  targetBranch.dispatchEvent(new Event("change"));
  
  log("已调换源分支和目标分支", "info");
}

function addAuthorTag(author: string) {
  if (!author || selectedAuthors.includes(author)) {
    return;
  }
  
  selectedAuthors.push(author);
  renderAuthorTags();
  
  localStorage.setItem("selectedAuthors", JSON.stringify(selectedAuthors));
}

function removeAuthorTag(author: string) {
  selectedAuthors = selectedAuthors.filter(a => a !== author);
  renderAuthorTags();
  
  localStorage.setItem("selectedAuthors", JSON.stringify(selectedAuthors));
}

function renderAuthorTags() {
  const authorTags = document.getElementById("author-tags") as HTMLElement;
  authorTags.innerHTML = "";
  
  selectedAuthors.forEach(author => {
    const tag = document.createElement("span");
    tag.className = "author-tag";
    tag.innerHTML = `
      ${author}
      <button class="author-tag-remove" data-author="${author}">×</button>
    `;
    authorTags.appendChild(tag);
  });
  
  document.querySelectorAll(".author-tag-remove").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const author = (e.target as HTMLElement).getAttribute("data-author");
      if (author) {
        removeAuthorTag(author);
      }
    });
  });
}

function loadFromCache() {
  const cachedRepoPath = localStorage.getItem("repoPath");
  const cachedSourceBranch = localStorage.getItem("sourceBranch");
  const cachedTargetBranch = localStorage.getItem("targetBranch");
  const cachedAuthors = localStorage.getItem("selectedAuthors");
  
  if (cachedRepoPath) {
    const repoPathInput = document.getElementById("repo-path") as HTMLInputElement;
    repoPathInput.value = cachedRepoPath;
  }
  
  if (cachedAuthors) {
    try {
      selectedAuthors = JSON.parse(cachedAuthors);
      renderAuthorTags();
    } catch (e) {
      console.error("Failed to parse cached authors:", e);
    }
  }
  
  const startTime = document.getElementById("start-time") as HTMLInputElement;
  const endTime = document.getElementById("end-time") as HTMLInputElement;
  
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDateTime = today.toISOString().slice(0, 16);
  
  startTime.value = startDateTime;
  endTime.value = "";
  
  return { cachedSourceBranch, cachedTargetBranch };
}

window.addEventListener("DOMContentLoaded", () => {
  checkTauriReady();
  
  if (isTauriReady) {
    log("Tauri 环境已就绪，请打开一个仓库。", "info");
  } else {
    log("检测到非 Tauri 环境，请在 Tauri 应用中运行。", "warning");
  }

  const { cachedSourceBranch, cachedTargetBranch } = loadFromCache();

  document.getElementById("open-repo-btn")?.addEventListener("click", openRepository);
  document.getElementById("compare-btn")?.addEventListener("click", compareBranches);
  document.getElementById("sync-btn")?.addEventListener("click", syncSelectedCommits);
  document.getElementById("select-all")?.addEventListener("change", toggleSelectAll);
  document.getElementById("swap-branches-btn")?.addEventListener("click", swapBranches);

  const authorFilter = document.getElementById("author-filter") as HTMLInputElement;
  authorFilter.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      const author = authorFilter.value.trim();
      if (author) {
        addAuthorTag(author);
        authorFilter.value = "";
      }
    }
  });

  const repoPathInput = document.getElementById("repo-path") as HTMLInputElement;
  repoPathInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      openRepository();
    }
  });
  
  window.cachedSourceBranch = cachedSourceBranch || undefined;
  window.cachedTargetBranch = cachedTargetBranch || undefined;
});