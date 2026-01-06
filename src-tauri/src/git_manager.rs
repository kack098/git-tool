use git2::{
    BranchType, Oid, Repository,
};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitCommit {
    pub id: String,
    pub message: String,
    pub author: String,
    pub email: String,
    pub time: i64,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitBranch {
    pub name: String,
    pub is_head: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommitDiff {
    pub source_commits: Vec<GitCommit>,
    pub missing_commits: Vec<GitCommit>,
}

pub struct GitManager {
    repo: Repository,
}

impl GitManager {
    pub fn open<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        let repo = Repository::open(path)
            .map_err(|e| format!("打开仓库失败: {}", e))?;
        Ok(GitManager { repo })
    }

    pub fn get_branches(&self) -> Result<Vec<GitBranch>, String> {
        let mut branches = Vec::new();
        
        let head = self.repo.head().ok();

        for branch_type in &[BranchType::Local, BranchType::Remote] {
            let branches_iter = self.repo
                .branches(Some(*branch_type))
                .map_err(|e| format!("获取分支失败: {}", e))?;

            for branch in branches_iter {
                let branch = branch.map_err(|e| format!("获取分支失败: {}", e))?;
                let (branch_obj, _) = branch;
                let name = branch_obj.name()
                    .map_err(|e| format!("获取分支名称失败: {}", e))?
                    .unwrap_or("unknown")
                    .to_string();

                let is_head = head.as_ref()
                    .and_then(|h| h.shorthand())
                    .map(|h| h == name)
                    .unwrap_or(false);

                branches.push(GitBranch { name, is_head });
            }
        }

        Ok(branches)
    }

    pub fn get_commits(
        &self,
        branch_name: &str,
        author_filter: Option<&str>,
        start_time: Option<i64>,
        end_time: Option<i64>,
    ) -> Result<Vec<GitCommit>, String> {
        let branch = self.repo
            .find_branch(branch_name, BranchType::Local)
            .or_else(|_| self.repo.find_branch(branch_name, BranchType::Remote))
            .map_err(|e| format!("查找分支失败: {}", e))?;

        let commit = branch
            .into_reference()
            .peel_to_commit()
            .map_err(|e| format!("获取提交失败: {}", e))?;

        let mut revwalk = self.repo
            .revwalk()
            .map_err(|e| format!("创建版本遍历失败: {}", e))?;

        revwalk
            .push(commit.id())
            .map_err(|e| format!("推送提交失败: {}", e))?;

        let mut commits = Vec::new();
        
        let authors: Vec<&str> = author_filter
            .map(|s| s.split(',').map(|a| a.trim()).filter(|a| !a.is_empty()).collect())
            .unwrap_or_default();

        for oid in revwalk {
            let oid = oid.map_err(|e| format!("获取提交ID失败: {}", e))?;
            let commit = self.repo
                .find_commit(oid)
                .map_err(|e| format!("查找提交失败: {}", e))?;

            let commit_time = commit.author().when().seconds();

            if let Some(start) = start_time {
                if commit_time < start {
                    continue;
                }
            }

            if let Some(end) = end_time {
                if commit_time > end {
                    continue;
                }
            }

            if !authors.is_empty() {
                let commit_author = commit.author().name().unwrap_or("").to_string();
                if !authors.iter().any(|a| commit_author.contains(a)) {
                    continue;
                }
            }

            commits.push(GitCommit {
                id: commit.id().to_string(),
                message: commit.message().unwrap_or("").to_string(),
                author: commit.author().name().unwrap_or("").to_string(),
                email: commit.author().email().unwrap_or("").to_string(),
                time: commit_time,
                summary: commit.summary().unwrap_or("").to_string(),
            });
        }

        Ok(commits)
    }

    pub fn compare_branches(
        &self,
        source_branch: &str,
        target_branch: &str,
        author_filter: Option<&str>,
        start_time: Option<i64>,
        end_time: Option<i64>,
    ) -> Result<CommitDiff, String> {
        let source_commits = self.get_commits(source_branch, author_filter, start_time, end_time)?;
        let target_commits = self.get_commits(target_branch, author_filter, start_time, end_time)?;

        let target_commit_keys: HashSet<(String, i64)> = target_commits
            .iter()
            .map(|c| (c.summary.trim().to_string(), c.time))
            .collect();
         eprintln!("[target_commit_keys={:?}]", target_commit_keys);
        eprintln!("[source_commits={:?}]", source_commits);
        let missing_commits: Vec<GitCommit> = source_commits
            .iter()
            .filter(|c| {
                let key = (c.summary.trim().to_string(), c.time);
                 eprintln!("[source_commit-key={:?}]", key);
                let is_missing = !target_commit_keys.contains(&key);
                if is_missing {
                    eprintln!("[源分支: {}] 未找到匹配: summary='{}', time={}", source_branch, c.summary.trim(), c.time);
                }
                is_missing
            })
            .cloned()
            .collect();

        Ok(CommitDiff {
            source_commits,
            missing_commits,
        })
    }

    pub fn cherry_pick_commits(
        &mut self,
        target_branch: &str,
        commit_ids: Vec<String>,
    ) -> Result<String, String> {
        let branch = self.repo
            .find_branch(target_branch, BranchType::Local)
            .map_err(|e| format!("查找分支失败: {}", e))?;

        let target_commit = branch
            .into_reference()
            .peel_to_commit()
            .map_err(|e| format!("获取提交失败: {}", e))?;

        let tree = target_commit.tree()
            .map_err(|e| format!("获取树对象失败: {}", e))?;

        self.repo
            .checkout_tree(&tree.into_object(), None)
            .map_err(|e| format!("切换分支失败: {}", e))?;

        self.repo
            .set_head(&format!("refs/heads/{}", target_branch))
            .map_err(|e| format!("设置 HEAD 失败: {}", e))?;

        drop(target_commit);

        let mut results = Vec::new();

        for commit_id in &commit_ids {
            let oid = Oid::from_str(commit_id)
                .map_err(|e| format!("解析提交ID失败: {}", e))?;

            let commit = self.repo
                .find_commit(oid)
                .map_err(|e| format!("查找提交失败: {}", e))?;

            let commit_id_str = commit.id().to_string();
            let commit_msg = commit.message().unwrap_or("").to_string();
            let author_name = commit.author().name().unwrap_or("").to_string();
            let author_email = commit.author().email().unwrap_or("").to_string();
            
            drop(commit);
            
            let result = self.cherry_pick_single(&commit_id_str, &commit_msg, &author_name, &author_email);
            match result {
                Ok(msg) => results.push(msg),
                Err(e) => return Err(e),
            }
        }

        Ok(format!("成功 cherry-pick 了 {} 个提交", commit_ids.len()))
    }

    fn cherry_pick_single(&mut self, commit_id: &str, commit_msg: &str, author_name: &str, author_email: &str) -> Result<String, String> {
        let oid = Oid::from_str(commit_id)
            .map_err(|e| format!("解析提交ID失败: {}", e))?;
        
        let commit = self.repo
            .find_commit(oid)
            .map_err(|e| format!("查找提交失败: {}", e))?;
        
        let mut cherrypick_options = git2::CherrypickOptions::new();
        let _oid = self.repo
            .cherrypick(&commit, Some(&mut cherrypick_options))
            .map_err(|e| format!("Cherry-pick 失败: {}", e))?;

        let signature = git2::Signature::now(author_name, author_email)
            .map_err(|e| format!("创建签名失败: {}", e))?;
        
        let tree_oid = self.repo
            .index()
            .map_err(|e| format!("获取索引失败: {}", e))?
            .write_tree()
            .map_err(|e| format!("写入树失败: {}", e))?;
        
        let tree = self.repo
            .find_tree(tree_oid)
            .map_err(|e| format!("查找树失败: {}", e))?;

        let head_commit = self.repo
            .head()
            .map_err(|e| format!("获取 HEAD 失败: {}", e))?
            .peel_to_commit()
            .map_err(|e| format!("获取 HEAD 提交失败: {}", e))?;

        let _oid = self.repo
            .commit(
                Some("HEAD"),
                &signature,
                &signature,
                commit_msg,
                &tree,
                &[&head_commit],
            )
            .map_err(|e| format!("提交失败: {}", e))?;

        Ok(format!("已 cherry-pick 提交 {}", commit_id))
    }
}