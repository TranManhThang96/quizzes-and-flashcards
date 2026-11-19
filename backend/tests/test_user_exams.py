async def test_exam_list_reports_best_score_and_attempts(
    user_client, make_user, make_topic, make_item, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, kind="question", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, items=[item.id])

    before = (await user_client.get("/api/exams")).json()
    assert before[0]["best_score"] is None
    assert before[0]["attempt_count"] == 0
    assert before[0]["last_attempt_id"] is None

    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{item.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")

    after = (await user_client.get("/api/exams")).json()
    assert after[0]["best_score"] == 100
    assert after[0]["attempt_count"] == 1
    assert after[0]["last_attempt_id"] == attempt["id"]
