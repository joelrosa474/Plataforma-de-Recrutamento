import asyncio
import logging
from collections import defaultdict
from threading import Lock
from typing import Dict, Optional, Set

logger = logging.getLogger("rh_api")


class NotificationBroadcaster:
    """
    Gerenciador de transmissão de notificações em tempo real via Server-Sent Events (SSE).
    Permite que múltiplos clientes conectados recebam atualizações instantâneas com thread-safety.
    """

    def __init__(self):
        self._subscribers: Dict[int, Set[asyncio.Queue]] = defaultdict(set)
        self._queue_loops: Dict[int, Optional[asyncio.AbstractEventLoop]] = {}
        self._lock = Lock()

    def subscribe(self, user_id: int) -> asyncio.Queue:
        """Cria e registra uma nova fila para o usuário conectado."""
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        try:
            loop: Optional[asyncio.AbstractEventLoop] = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        with self._lock:
            self._subscribers[user_id].add(queue)
            self._queue_loops[id(queue)] = loop
            total = len(self._subscribers[user_id])
        logger.debug(f"[SSE] Usuário {user_id} inscrito. Total de conexões ativas: {total}")
        return queue

    def unsubscribe(self, user_id: int, queue: asyncio.Queue):
        """Remove a fila quando a conexão for encerrada."""
        with self._lock:
            if user_id in self._subscribers:
                self._subscribers[user_id].discard(queue)
                if not self._subscribers[user_id]:
                    del self._subscribers[user_id]
            self._queue_loops.pop(id(queue), None)
        logger.debug(f"[SSE] Conexão encerrada para o usuário {user_id}.")

    @staticmethod
    def _enqueue_safe(queue: asyncio.Queue, data: dict):
        try:
            queue.put_nowait(data)
        except asyncio.QueueFull:
            logger.warning("[SSE] Fila cheia. Notificação descartada na sessão.")

    def broadcast(self, user_id: int, data: dict):
        """Transmite uma notificação para todas as sessões ativas do usuário."""
        with self._lock:
            targets = [
                (queue, self._queue_loops.get(id(queue)))
                for queue in self._subscribers.get(user_id, set())
            ]

        for queue, loop in targets:
            try:
                if loop is not None and not loop.is_closed():
                    loop.call_soon_threadsafe(self._enqueue_safe, queue, data)
                else:
                    self._enqueue_safe(queue, data)
            except Exception as e:
                logger.warning(f"[SSE] Falha ao despachar evento para o usuário {user_id}: {e}")


# Instância singleton global do broadcaster
notification_broadcaster = NotificationBroadcaster()
