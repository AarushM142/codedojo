/** One-click functions for people who want to try "defend any function" without code of their own. */
export interface Sample { name: string; code: string; calls: string[] }

export const samples: Sample[] = [
  { name: "Binary search", code: `function binarySearch(list, target) {
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (list[mid] === target) return mid;
    if (list[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}`, calls: ["binarySearch([2, 5, 8, 12, 16], 16)", "binarySearch([2, 5, 8, 12, 16], 2)", "binarySearch([2, 5, 8, 12, 16], 8)", "binarySearch([2, 5, 8, 12, 16], 9)"] },
  { name: "Bubble sort", code: `function bubbleSort(input) {
  const list = [...input];
  for (let end = list.length - 1; end > 0; end--) {
    let swapped = false;
    for (let i = 0; i < end; i++) {
      if (list[i] > list[i + 1]) {
        [list[i], list[i + 1]] = [list[i + 1], list[i]];
        swapped = true;
      }
    }
    if (!swapped) break;
  }
  return list;
}`, calls: ["bubbleSort([3, 1, 2])", "bubbleSort([4, 3, 2, 1])", "bubbleSort([1, 2, 3])"] },
  { name: "Exam grade", code: `function grade(marks, total) {
  const percent = Math.floor((marks / total) * 100);
  if (percent > 100) return "Check the marks";
  if (percent >= 75) return "Distinction";
  if (percent >= 60) return "First class";
  if (percent >= 40) return "Pass";
  return "Fail";
}`, calls: ["grade(45, 60)", "grade(30, 50)", "grade(20, 50)", "grade(10, 50)"] },
];
