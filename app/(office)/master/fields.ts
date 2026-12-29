import type { Field } from "@/components/Act";
export const itemFields = (i?: any): Field[] => [
  { name: "kind", label: "구분", type: "select", value: i?.kind, options: [{ value: "product", label: "제품" }, { value: "material", label: "자재" }] },
  { name: "code", label: "품번", value: i?.code }, { name: "name", label: "품명", value: i?.name }, { name: "spec", label: "규격", value: i?.spec, required: false }, { name: "unit", label: "단위", value: i?.unit ?? "EA" },
  { name: "drawing_no", label: "도면 번호", value: i?.drawing_no, required: false }, { name: "drawing_rev", label: "도면 개정", value: i?.drawing_rev, required: false, hint: "바꾸면 진행 중인 작업은 새 도면을 확인할 때까지 멈춥니다" },
  { name: "safety_stock", label: "안전재고", type: "number", step: "0.001", min: 0, value: i?.safety_stock ?? 0 },
  ...(i ? [{ name: "active", label: "사용", type: "select" as const, value: i.active ? "yes" : "no", options: [{ value: "yes", label: "사용함" }, { value: "no", label: "사용 안 함" }] }] : []),
];
