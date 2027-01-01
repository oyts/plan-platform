package com.oyts.planplatform.ai;

public class AiFailure extends RuntimeException {
    public enum Code { DISABLED, NOT_IMPLEMENTED, INVALID_CONFIG, BUSY, TIMEOUT, UPSTREAM_UNAVAILABLE, INVALID_OUTPUT, COVERAGE_MISMATCH }
    private final Code code;
    private final boolean uncertain;
    public enum Reason { OUTPUT_INVALID, OUTPUT_TRUNCATED, USAGE_MISSING, JSON_INVALID, ENVELOPE_INVALID, DIALOGUE_BODY_MISSING, DRAFT_INVALID, COVERAGE_MISMATCH, MODE_MISMATCH, BUDGET_EXCEEDED, UPSTREAM_RESPONSE, UPSTREAM_FINISH, UPSTREAM, TIMEOUT }
    private final Reason reason;
    private final AiProvider.Result candidate;
    private final String validationHint;
    private final String validationPath;
    public AiFailure(Code code) { this(code, code == Code.TIMEOUT || code == Code.UPSTREAM_UNAVAILABLE); }
    public AiFailure(Code code, boolean uncertain) { this(code,uncertain,code==Code.TIMEOUT?Reason.TIMEOUT:code==Code.INVALID_OUTPUT?Reason.OUTPUT_INVALID:Reason.UPSTREAM,null); }
    public AiFailure(Code code,boolean uncertain,Reason reason,AiProvider.Result candidate){this(code,uncertain,reason,candidate,null,null);}
    private AiFailure(Code code,boolean uncertain,Reason reason,AiProvider.Result candidate,String validationHint,String validationPath){
        super("AI 服务暂不可用（"+code.name()+"），已保存的计划不受影响。");
        this.code=code;this.uncertain=uncertain;this.reason=reason;this.candidate=candidate;this.validationHint=validationHint;this.validationPath=validationPath;
    }
    static AiFailure invalidDraft(String hint) { return invalidDraft("$.draft",hint); }
    static AiFailure invalidDraft(String path,String hint) { return validation(Reason.DRAFT_INVALID,path,hint); }
    static AiFailure validation(Reason reason,String path,String hint) { return new AiFailure(Code.INVALID_OUTPUT,false,reason,null,hint,path); }
    static AiFailure coverage(String path,String hint) { return new AiFailure(Code.COVERAGE_MISMATCH,false,Reason.COVERAGE_MISMATCH,null,hint,path); }
    String validationHint() { return validationHint; }
    String validationPath() { return validationPath; }
    public Reason reason(){return reason;}
    AiProvider.Result candidate(){return candidate;}
    public Code code() { return code; }
    public boolean uncertain() { return uncertain; }
}
