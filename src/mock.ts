// Canned responses so the UI can be explored without any model backend.

export function mockThinking(prompt: string): string {
  const topic = prompt.trim().slice(0, 40) || "첨부한 파일";
  return `사용자가 "${topic}"에 대해 물었다.\n핵심을 먼저 정리하고, 표로 비교하면 읽기 쉬울 것 같다.\n예시 코드가 있으면 도움이 될 수 있으니 짧게 덧붙이자.`;
}

export function mockReply(prompt: string, opts: { web?: boolean; model?: string } = {}): string {
  const topic = prompt.trim().slice(0, 40) || "첨부한 파일";
  const web = opts.web ? "\n\n웹 검색 결과 3건을 참고했습니다 (UI 데모용 가상 결과)." : "";
  return `**${topic}**에 대한 답변 예시입니다. 지금은 UI 미리보기라 실제 모델이 연결되어 있지 않고, 이 응답은 미리 준비된 문장입니다.${web}

### 요약

| 항목 | 내용 |
| --- | --- |
| 모델 | \`${opts.model ?? "openspark-agent:8b"}\` |
| 실행 위치 | 로컬 (오프라인) |
| 상태 | UI 데모 |

### 다음 단계

1. 백엔드(OpenSpark 서버)를 연결하면 실제 스트리밍 응답이 표시됩니다.
2. 입력창 오른쪽 모델 선택기에서 다른 모델을 고를 수 있습니다.
3. 설정에서 컨텍스트 길이와 에이전트 모드를 조정하세요.

\`\`\`ts
// 예시: OpenAI 호환 엔드포인트 호출
const res = await fetch("http://localhost:11434/v1/chat/completions", {
  method: "POST",
  body: JSON.stringify({ model: "openspark-agent:8b", messages }),
});
\`\`\``;
}
