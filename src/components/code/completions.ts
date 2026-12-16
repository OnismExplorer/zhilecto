import { completeAnyWord, completeFromList, snippetCompletion as s, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import type { CodingLanguage } from "@/lib/question-types";

/**
 * Completion vocabulary per language: keywords, the standard library a solution usually needs,
 * and snippets for the usual input/output and loop shapes. Words already in the document are
 * offered too (identifiers the learner declared).
 */
const words = (type: string, list: string, boost = 0): Completion[] => list.split(/\s+/).filter(Boolean).map((label) => ({ label, type, boost }));

const C_KEYWORDS = "auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while";

const VOCAB: Partial<Record<CodingLanguage, Completion[]>> = {
  java: [
    ...words("keyword", "abstract boolean break byte case catch char class continue default do double else enum extends final finally float for if implements import instanceof int interface long new package private protected public return short static super switch this throw throws try void while var record null true false"),
    ...words("type", "String Integer Long Double Boolean Character Math List ArrayList LinkedList Map HashMap TreeMap LinkedHashMap Set HashSet TreeSet Deque ArrayDeque Queue Stack PriorityQueue Arrays Collections StringBuilder Scanner BufferedReader InputStreamReader PrintWriter StringTokenizer System Comparator Optional Collectors IOException BigInteger BigDecimal", 1),
    ...words("method", "println print printf readLine nextInt nextLong nextLine next hasNext split parseInt parseLong valueOf length size add get put getOrDefault containsKey remove isEmpty sort stream toCharArray charAt substring append toString equals compareTo max min abs offer poll peek push pop"),
    s("System.out.println(${});", { label: "sout", detail: "打印一行", type: "text", boost: 2 }),
    s("public static void main(String[] args) throws IOException {\n\t${}\n}", { label: "main", detail: "main 方法", type: "text" }),
    s("for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}", { label: "fori", detail: "下标循环", type: "text" }),
    s("for (${int} ${x} : ${list}) {\n\t${}\n}", { label: "foreach", detail: "遍历", type: "text" }),
    s("BufferedReader in = new BufferedReader(new InputStreamReader(System.in));", { label: "reader", detail: "读取标准输入", type: "text" }),
    s("Scanner sc = new Scanner(System.in);", { label: "scanner", detail: "Scanner 读入", type: "text" }),
  ],
  cpp: [
    ...words("keyword", `${C_KEYWORDS} bool class namespace using template typename public private protected virtual new delete nullptr true false this operator try catch throw constexpr`),
    ...words("type", "vector string map unordered_map set unordered_set multiset pair queue priority_queue stack deque array bitset tuple greater less", 1),
    ...words("function", "cin cout cerr endl getline sort stable_sort reverse max min swap abs lower_bound upper_bound binary_search accumulate fill memset unique next_permutation push_back emplace_back pop_back push pop top front back begin end rbegin rend size empty clear insert erase find count make_pair to_string stoi stol printf scanf"),
    s("int main() {\n\tios::sync_with_stdio(false);\n\tcin.tie(nullptr);\n\t${}\n\treturn 0;\n}", { label: "main", detail: "main 函数", type: "text" }),
    s("for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}", { label: "fori", detail: "下标循环", type: "text" }),
    s("for (auto &${x} : ${v}) {\n\t${}\n}", { label: "forr", detail: "范围 for", type: "text" }),
    s("#include <bits/stdc++.h>\nusing namespace std;\n", { label: "#include", detail: "常用头文件", type: "text" }),
  ],
  c: [
    ...words("keyword", C_KEYWORDS),
    ...words("function", "printf scanf puts gets getchar putchar malloc calloc realloc free memset memcpy strlen strcmp strcpy strcat qsort abs sqrt pow"),
    s("int main(void) {\n\t${}\n\treturn 0;\n}", { label: "main", detail: "main 函数", type: "text" }),
    s("for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}", { label: "fori", detail: "下标循环", type: "text" }),
    s('scanf("%d", &${x});', { label: "scanf", detail: "读入整数", type: "text", boost: 1 }),
    s('printf("%d\\n", ${x});', { label: "printf", detail: "输出整数", type: "text", boost: 1 }),
  ],
  go: [
    ...words("keyword", "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false iota"),
    ...words("type", "int int64 int32 uint uint64 float64 string byte rune bool error", 1),
    ...words("function", "append len cap make new copy delete panic recover print println"),
    ...words("function", "fmt.Println fmt.Printf fmt.Sprintf fmt.Scan fmt.Fscan fmt.Fprintln fmt.Fprintf bufio.NewReader bufio.NewWriter bufio.NewScanner os.Stdin os.Stdout strconv.Atoi strconv.Itoa strings.Split strings.Fields strings.TrimSpace strings.Join sort.Ints sort.Slice sort.Strings math.Max math.Min"),
    s("for ${i} := 0; ${i} < ${n}; ${i}++ {\n\t${}\n}", { label: "fori", detail: "下标循环", type: "text" }),
    s("for ${i}, ${v} := range ${list} {\n\t${}\n}", { label: "forr", detail: "range 遍历", type: "text" }),
    s("if err != nil {\n\t${}\n}", { label: "iferr", detail: "错误处理", type: "text" }),
    s("func ${name}(${}) {\n\t${}\n}", { label: "func", detail: "函数", type: "text" }),
  ],
  rust: [
    ...words("keyword", "as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while"),
    ...words("type", "Vec String HashMap HashSet BTreeMap BTreeSet VecDeque BinaryHeap Option Some None Result Ok Err usize isize i32 i64 u32 u64 f64 bool char str", 1),
    ...words("function", "println! print! eprintln! format! vec! unwrap parse collect iter into_iter map filter sum len push pop insert get contains_key sort sort_unstable reverse split_whitespace split_ascii_whitespace trim lines chars to_string"),
    s("fn main() {\n\t${}\n}", { label: "main", detail: "main 函数", type: "text" }),
    s("for ${i} in 0..${n} {\n\t${}\n}", { label: "fori", detail: "区间循环", type: "text" }),
    s("let ${x}: ${i64} = it.next().unwrap().parse().unwrap();", { label: "readnum", detail: "读一个数", type: "text" }),
  ],
  python: [
    ...words("function", "sys.stdin.readline sys.stdin.read sys.setrecursionlimit collections.Counter collections.defaultdict collections.deque heapq.heappush heapq.heappop bisect.bisect_left bisect.bisect_right itertools.permutations itertools.combinations functools.lru_cache functools.cache math.gcd math.inf"),
    s("data = sys.stdin.read().split()", { label: "readall", detail: "读取全部输入", type: "text", boost: 1 }),
    s("n = int(input())", { label: "readint", detail: "读一个整数", type: "text" }),
    s("${a}, ${b} = map(int, input().split())", { label: "readints", detail: "读一行整数", type: "text" }),
    s('if __name__ == "__main__":\n\tmain()', { label: "ifmain", detail: "程序入口", type: "text" }),
  ],
  javascript: [
    s('const lines = require("fs").readFileSync(0, "utf8").trim().split("\\n");', { label: "readlines", detail: "读取全部输入", type: "text", boost: 1 }),
    s("const [${a}, ${b}] = lines[${0}].split(\" \").map(Number);", { label: "readnums", detail: "解析一行数字", type: "text" }),
    s("console.log(${});", { label: "log", detail: "输出", type: "text" }),
  ],
  shell: [
    ...words("keyword", "if then elif else fi for in do done while until case esac function return local export"),
    ...words("function", "echo read printf expr test let seq sort uniq awk sed cut tr wc head tail"),
  ],
};
VOCAB.typescript = [...(VOCAB.javascript ?? []), ...words("type", "number string boolean any unknown never void Record Array Map Set", 1)];

/** Completion sources added on top of what the language mode provides. */
export function completionSources(language: CodingLanguage): CompletionSource[] {
  const list = VOCAB[language];
  // JavaScript and Python modes already complete local names; the others get document words.
  const local = language === "javascript" || language === "typescript" || language === "python" ? [] : [completeAnyWord];
  return [...(list ? [completeFromList(list)] : []), ...local];
}
