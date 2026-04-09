"""Confluence Cloud connector."""
import re, httpx
from typing import AsyncIterator
from .base import BaseConnector

class ConfluenceConnector(BaseConnector):
    BASE_URL = "https://{domain}.atlassian.net/wiki/rest/api"

    def __init__(self, config: dict, tenant_id: str):
        super().__init__(config, tenant_id)
        self.domain = config["domain"]
        self.space = config["space_key"]
        self.username = config["username"]
        self.api_token = config["api_token"]
        self.limit = config.get("page_limit", 50)

    def _auth(self):
        return httpx.BasicAuth(self.username, self.api_token)

    async def fetch_pages(self) -> AsyncIterator[dict]:
        offset = 0
        while True:
            url = f"{self.BASE_URL.format(domain=self.domain)}/space/{self.space}/content"
            params = {"type": "page", "limit": self.limit, "start": offset, "expand": "body.storage"}
            async with httpx.AsyncClient(auth=self._auth(), timeout=30) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
            for page in data.get("results", []):
                body = page.get("body", {}).get("storage", {}).get("value", "")
                yield {
                    "title": page.get("title", ""),
                    "url": page.get("_links", {}).get("webui", ""),
                    "content": re.sub(r"<[^>]+>", " ", body).strip(),
                    "source_updated_at": page.get("version", {}).get("when"),
                }
            offset += self.limit
            if len(data.get("results", [])) < self.limit:
                break
