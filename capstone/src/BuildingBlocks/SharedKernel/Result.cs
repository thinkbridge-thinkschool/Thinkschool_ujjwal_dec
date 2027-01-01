namespace SharedKernel;

/// <summary>A broken rule. Code is stable (for clients and tests); Message is for people.</summary>
public sealed record Error(string Code, string Message)
{
    public static readonly Error None = new("", "");
}

/// <summary>Outcome of a command: broken business rules are values, not exceptions.</summary>
public class Result
{
    protected Result(Error error) => Error = error;

    public Error Error { get; }
    public bool IsSuccess => Error == Error.None;
    public bool IsFailure => !IsSuccess;

    public static Result Success() => new(Error.None);
    public static Result Failure(Error error) => new(error);
    public static Result<T> Success<T>(T value) => Result<T>.Success(value);
    public static Result<T> Failure<T>(Error error) => Result<T>.Failure(error);
}

public sealed class Result<T> : Result
{
    private readonly T? _value;

    private Result(T? value, Error error) : base(error) => _value = value;

    /// <summary>Only valid on success; reading it after a failure is a programming error.</summary>
    public T Value => IsSuccess ? _value! : throw new InvalidOperationException($"No value: the result failed with {Error.Code}.");

    public static Result<T> Success(T value) => new(value, Error.None);
    public static new Result<T> Failure(Error error) => new(default, error);
}
