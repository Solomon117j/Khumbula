import time

from backend_common.database import complete_job, get_pending_jobs, initialize_database


def process_job(job):
    if job["jobType"] == "quiz_generation":
        return {
            "message": "Quiz generation stub completed.",
            "questions": [
                {
                    "question": "What should you review next?",
                    "answer": "Connect a real AI service in the worker."
                }
            ]
        }

    if job["jobType"] == "pdf_export":
        return {
            "message": "PDF export stub completed.",
            "fileUrl": "/exports/mock-export.pdf"
        }

    return {
        "message": f"No handler implemented yet for {job['jobType']}."
    }


def main():
    initialize_database()
    while True:
        jobs = get_pending_jobs()
        for job in jobs:
            result = process_job(job)
            complete_job(job["id"], result)
        time.sleep(5)


if __name__ == "__main__":
    main()
