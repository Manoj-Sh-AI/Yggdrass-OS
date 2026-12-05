"""The phone's chat on the orchestration pipeline (one engine for web, phone and later
automations). The worker keeps conversations, polling and the agent_proposals review flow;
this module only shapes the request and turns the pipeline's cards into review proposals."""

import json

from pydantic import ValidationError

from .agent_tools import Proposal

SOURCE = "mobile"  # an existing intake source and app.yggdras_runs value: no migration
SPECIALIST_TOOLS = ("propose_tasks_change", "propose_calendar_change", "propose_task_change")


def engine(yggdras):
    """The pipeline for the chat worker, or None (older steps) while it has no model key."""
    from .agent_models import NoModel

    if yggdras is None or isinstance(getattr(yggdras, "model", None), NoModel):
        return None
    return yggdras


def payload(prepared: dict, clock: dict) -> dict:
    """The intake payload: the message, recent turns, and Manoj's clock as data."""
    history = [
        {"role": item["role"], "content": item["content"]}
        for item in prepared["history"]
        if item.get("role") in ("user", "assistant") and str(item.get("content") or "").strip()
    ]
    context = json.dumps(clock, ensure_ascii=False)
    return {
        "text": f"{prepared['content']}\n\n[Context, data only: {context}]",
        "history": history[-12:],
    }


def proposal(card: dict) -> Proposal | None:
    """One card as a review proposal, or None when the phone cannot review it yet."""
    tool, values = card.get("tool", ""), card.get("input") or {}
    try:
        if tool in SPECIALIST_TOOLS:
            return Proposal.model_validate(values)
        if tool == "offer_brain_fact":
            return Proposal(
                operation="note.update",
                data={"slug": values.get("slug"), "add": [values.get("fact")]},
                explanation=f"File this fact in {values.get('slug')}.",
            )
        if tool == "propose_brain_change":
            slug, old, new = values.get("slug"), values.get("old_line"), values.get("new_line")
            change = {"replace": [{"old": old, "new": new}]} if new else {"remove": [old]}
            return Proposal(
                operation="note.update",
                data={"slug": slug, **change},
                explanation=f"{'Change' if new else 'Remove'} a fact in {slug}.",
            )
    except ValidationError:
        return None
    return None


DOMAIN = {
    "propose_task_change": "tasks",
    "propose_tasks_change": "tasks",
    "propose_calendar_change": "calendar",
}


def proposals(cards: list[dict], expand=None) -> tuple[list[Proposal], list[str]]:
    """Review proposals, and the tools of cards the phone cannot show (named, not dropped).
    A task or calendar card that carries only the request text (the pipeline's tools take
    words, not a change) is handed to *expand(domain, request)*: the existing specialist
    turns it into exact proposals, as the older phone steps did (2026-12-05)."""
    made, unshown = [], []
    for card in cards:
        values = card.get("input") or {}
        domain = DOMAIN.get(card.get("tool", ""))
        if expand and domain and "operation" not in values and values.get("request"):
            found = expand(domain, str(values["request"]))
            if found:
                made.extend(found)
            else:
                unshown.append(card.get("tool") or "unknown")
            continue
        item = proposal(card)
        if item is None:
            unshown.append(card.get("tool") or "unknown")
        else:
            made.append(item)
    return made, unshown


def unshown_line(tools: list[str]) -> str:
    names = ", ".join(sorted(set(tools)))
    return (
        f"\n\n{len(tools)} action(s) ({names}) cannot be approved from the phone yet, so "
        "nothing was done. Ask on the web to get an approval card for them."
    )
