use crate::models::UpdateCheckReport;
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::time::Duration;

pub const GITHUB_REPO_URL: &str = "https://github.com/GuilingQiyu/RainShell";
const GITHUB_API_LATEST: &str = "https://api.github.com/repos/GuilingQiyu/RainShell/releases/latest";
const GITHUB_API_LIST: &str = "https://api.github.com/repos/GuilingQiyu/RainShell/releases?per_page=5";

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    published_at: Option<String>,
    body: Option<String>,
}

pub fn parse_semver_tuple(v: &str) -> Option<(u64, u64, u64)> {
    let stripped = v.trim().trim_start_matches(['v', 'V']);
    let core = stripped.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

pub async fn check_for_updates() -> Result<UpdateCheckReport> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent(format!("RainShell/{current_version}"))
        .build()
        .context("创建 HTTP 客户端失败")?;

    let resp = client
        .get(GITHUB_API_LATEST)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .context("连接 GitHub Releases API 失败，请检查网络或代理设置")?;

    let release: GithubRelease = if resp.status().is_success() {
        resp.json().await.context("解析版本响应 JSON 失败")?
    } else if resp.status() == reqwest::StatusCode::NOT_FOUND {
        let list_resp = client
            .get(GITHUB_API_LIST)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .context("连接 GitHub Releases 列表接口失败")?;
        if !list_resp.status().is_success() {
            return Err(anyhow!("GitHub API 返回状态码 {}", list_resp.status()));
        }
        let items: Vec<GithubRelease> = list_resp
            .json()
            .await
            .context("解析 Releases 列表 JSON 失败")?;
        items
            .into_iter()
            .next()
            .ok_or_else(|| anyhow!("仓库尚无可用 Release 发布记录"))?
    } else {
        return Err(anyhow!("GitHub API 返回状态码 {}", resp.status()));
    };

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let has_update = is_newer_version(&current_version, &latest_version);

    Ok(UpdateCheckReport {
        current_version,
        latest_version,
        has_update,
        release_url: if release.html_url.is_empty() {
            format!("{GITHUB_REPO_URL}/releases")
        } else {
            release.html_url
        },
        published_at: release.published_at,
        release_notes: release.body.unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_newer_version() {
        assert!(is_newer_version("0.3.0", "0.3.1"));
        assert!(is_newer_version("0.3.0", "v0.10.0"));
        assert!(is_newer_version("0.3.0", "1.0.0"));
        assert!(!is_newer_version("0.3.0", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "v0.3.0"));
        assert!(!is_newer_version("0.3.0", "0.2.9"));
    }
}
