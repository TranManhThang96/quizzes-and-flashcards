async def test_exam_list_reports_best_score_and_attempts(
    user_client, make_user, make_topic, make_question, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, format="mcq", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, questions=[question.id])

    before = (await user_client.get("/api/exams")).json()
    assert before[0]["best_score"] is None and before[0]["attempt_count"] == 0

    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{question.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")

    after = (await user_client.get("/api/exams")).json()
    assert after[0]["best_score"] == 100
    assert after[0]["attempt_count"] == 1
    assert after[0]["last_attempt_id"] == attempt["id"]
