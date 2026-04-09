"""Base connector interface."""
from abc import ABC, abstractmethod
from typing import AsyncIterator

class BaseConnector(ABC):
    def __init__(self, config: dict, tenant_id: str):
        self.config = config
        self.tenant_id = tenant_id

    @abstractmethod
    async def fetch_pages(self) -> AsyncIterator[dict]:
        raise NotImplementedError  # title, url, content, source_updated_at

    async def close(self) -> None:
        pass
