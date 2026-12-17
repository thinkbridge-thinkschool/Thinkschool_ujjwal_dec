```

BenchmarkDotNet v0.15.8, macOS Sonoma 14.5 (23F79) [Darwin 23.5.0]
Apple M1, 1 CPU, 8 logical and 8 physical cores
.NET SDK 10.0.404
  [Host]     : .NET 10.0.15 (10.0.15, 10.0.1526.53008), Arm64 RyuJIT armv8.0-a
  Job-YFEFPZ : .NET 10.0.15 (10.0.15, 10.0.1526.53008), Arm64 RyuJIT armv8.0-a

IterationCount=10  WarmupCount=3  

```
| Method     | Mean     | Error    | StdDev   | Ratio | RatioSD | Gen0      | Gen1     | Gen2     | Allocated | Alloc Ratio |
|----------- |---------:|---------:|---------:|------:|--------:|----------:|---------:|---------:|----------:|------------:|
| Tracked    | 28.22 ms | 3.989 ms | 2.638 ms |  1.01 |    0.13 | 1875.0000 | 875.0000 | 375.0000 |  10.99 MB |        1.00 |
| NoTracking | 16.40 ms | 1.110 ms | 0.581 ms |  0.59 |    0.06 | 1031.2500 | 468.7500 | 187.5000 |   5.61 MB |        0.51 |
