mod git_manager;

use git_manager::{GitBranch, GitCommit, CommitDiff, GitManager};

#[tauri::command]
fn open_repository(path: String) -> Result<String, String> {
    let _manager = GitManager::open(&path)?;
    Ok("仓库打开成功".to_string())
}

#[tauri::command]
fn get_branches(path: String) -> Result<Vec<GitBranch>, String> {
    let _manager = GitManager::open(&path)?;
    _manager.get_branches()
}

#[tauri::command]
fn get_commits(
    path: String,
    branch_name: String,
    author_filter: Option<String>,
    start_time: Option<i64>,
    end_time: Option<i64>,
) -> Result<Vec<GitCommit>, String> {
    let manager = GitManager::open(&path)?;
    manager.get_commits(&branch_name, author_filter.as_deref(), start_time, end_time)
}

#[tauri::command]
fn compare_branches(
    path: String,
    source_branch: String,
    target_branch: String,
    author_filter: Option<String>,
    start_time: Option<i64>,
    end_time: Option<i64>,
) -> Result<CommitDiff, String> {
    let manager = GitManager::open(&path)?;
    manager.compare_branches(&source_branch, &target_branch, author_filter.as_deref(), start_time, end_time)
}

#[tauri::command]
fn cherry_pick_commits(
    path: String,
    target_branch: String,
    commit_ids: Vec<String>,
) -> Result<String, String> {
    let mut manager = GitManager::open(&path)?;
    manager.cherry_pick_commits(&target_branch, commit_ids)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            open_repository,
            get_branches,
            get_commits,
            compare_branches,
            cherry_pick_commits
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
