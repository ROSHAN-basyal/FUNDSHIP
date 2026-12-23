package com.sajilo.split;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

public class LedgerTest {
    @Test public void leftoverRupeesGoToWhoeverPaid() {
        Map<String, Long> shares = Ledger.equalShares(200, Arrays.asList("me", "a", "b"), "me");
        assertEquals(68L, (long) shares.get("me"));
        assertEquals(66L, (long) shares.get("a"));
        assertEquals(66L, (long) shares.get("b"));
    }

    @Test public void leftoverRupeesGoToTheFirstPersonWhenThePayerIsNotIncluded() {
        Map<String, Long> shares = Ledger.equalShares(100, Arrays.asList("a", "b", "c"), "me");
        assertEquals(34L, (long) shares.get("a"));
        assertEquals(33L, (long) shares.get("c"));
        assertEquals(0, Ledger.equalShares(100, new ArrayList<>(), "me").size());
    }

    @Test public void peopleWithOpenBalancesComeFirst() throws JSONException {
        List<String> names = new ArrayList<>();
        for (Ledger.Person person : Ledger.people(snapshot())) names.add(person.name + " " + person.amount);
        assertEquals(Arrays.asList("Nawaraj Poudel 1850", "Sujata Aryal -130", "Kiran Shrestha 0"), names);
        assertNull(Ledger.person(snapshot(), "nobody"));
    }

    @Test public void theLastPersonYouDealtWithIsOfferedFirst() throws JSONException {
        List<String> names = new ArrayList<>();
        for (JSONObject person : Ledger.peopleByRecency(snapshot())) names.add(person.getString("name"));
        assertEquals(Arrays.asList("Sujata Aryal", "Kiran Shrestha", "Nawaraj Poudel"), names);
    }

    @Test public void aSplitIsOneWaitingEntryWithEveryAnswer() throws JSONException {
        List<Ledger.Sent> waiting = Ledger.waiting(snapshot());
        assertEquals(1, waiting.size());
        assertEquals("s1", waiting.get(0).key);
        assertEquals(1, waiting.get(0).waiting.size());
        assertEquals(2, waiting.get(0).shares.size());
        assertEquals(66, waiting.get(0).waitingTotal());
    }

    @Test public void historyIsNewestFirstAndOnlyWithThatPerson() throws JSONException {
        List<String> ids = new ArrayList<>();
        for (JSONObject item : Ledger.historyWith(snapshot(), "sujata")) ids.add(item.getString("id"));
        assertEquals(Arrays.asList("p3", "p1"), ids);
    }

    private static JSONObject snapshot() throws JSONException {
        return new JSONObject()
            .put("user", new JSONObject().put("id", "me").put("name", "Roshan Basyal"))
            .put("connections", new JSONArray()
                .put(person("kiran", "Kiran Shrestha")).put(person("nawaraj", "Nawaraj Poudel")).put(person("sujata", "Sujata Aryal")))
            .put("ledger", new JSONArray()
                .put(new JSONObject().put("personId", "sujata").put("name", "Sujata Aryal").put("amount", -130))
                .put(new JSONObject().put("personId", "nawaraj").put("name", "Nawaraj Poudel").put("amount", 1850)))
            .put("payments", new JSONObject()
                .put("incoming", new JSONArray())
                .put("outgoing", new JSONArray().put(lend("p2", "kiran", "me", 66, "s1", "pending", "2026-12-20T10:00:00.000Z"))))
            .put("transactions", new JSONArray()
                .put(lend("p1", "me", "sujata", 640, null, "verified", "2026-12-18T10:00:00.000Z"))
                .put(lend("p3", "sujata", "me", 66, "s1", "verified", "2026-12-20T10:00:01.000Z")));
    }

    private static JSONObject person(String id, String name) throws JSONException { return new JSONObject().put("id", id).put("name", name); }

    private static JSONObject lend(String id, String payer, String payee, long amount, String split, String status, String at) throws JSONException {
        return new JSONObject().put("id", id).put("payerId", payer).put("payeeId", payee).put("initiatorId", payee).put("amount", amount)
            .put("purpose", "Momo").put("splitId", split == null ? JSONObject.NULL : split).put("status", status).put("createdAt", at);
    }
}
