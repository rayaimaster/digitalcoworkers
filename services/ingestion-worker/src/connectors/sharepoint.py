"""SharePoint connector via Microsoft Graph API."""
import httpx
from typing import AsyncIterator
from .base import BaseConnector

class SharePointConnector(BaseConnector):
    GRAPH_URL = "https://graph.microsoft.com/v1.0"

    def __init__(self, config: dict, tenant_id: str):
        super().__init__(config, tenant_id)
        self.client_id = config["client_id"]
        self.client_secret = config["client_secret"]
        self.site_id = config["site_id"]
        self._token = ""

    async def _acquire_token(self) -> str:
        if self._token:
            return self._token
        res = await httpx.AsyncClient().post(
            f"https://login.microsoftonline.com/{self.tenant_id}/oauth2/v2.0/token",
            data={"client_id": self.client_id, "client_secret": self.client_secret,
                  "scope": "https://graph.microsoft.com/.default", "grant_type": "client_credentials"},
        )
        res.raise_for_status()
        self._token = res.json()["access_token"]
        return self._token

    async def _graph_get(self, path: str) -> dict:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(f"{self.GRAPH_URL}{path}",
                headers={"Authorization": f"Bearer {await self._acquire_token()}"})
        resp.raise_for_status()
        return resp.json()

    async def fetch_pages(self) -> AsyncIterator[dict]:
        data = await self._graph_get(f"/sites/{self.site_id}/pages?$top=50")
        for page in data.get("value", []):
            yield {
                "title": page.get("title", ""),
                "url": page.get("webUrl", ""),
                "content": page.get("content", ""),
                "source_updated_at": page.get("lastModifiedDateTime"),
            }
